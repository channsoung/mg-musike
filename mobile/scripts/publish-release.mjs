// Publishes the APK built by build-apk.mjs as a GitHub release (tag v<version>), where the app's updater finds it
// (web/src/stores/appUpdate.ts). Run after `pnpm apk`, or use `pnpm apk:release` for both.
//
// Needs a GitHub token that may write to the repository's releases, in GITHUB_TOKEN (or GH_TOKEN): a fine-grained
// token with "Contents: Read and write" on this repository. It is only sent to api.github.com.
// What's new: MUSIKE_NOTES if set, otherwise the commit subjects since the previous release's tag.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(mobile, "..");
const { version } = JSON.parse(readFileSync(join(mobile, "package.json"), "utf8"));
const tag = `v${version}`;
const apk = join(repoRoot, "release", `Musike-Setup-${version}-Android.apk`);

const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};
const git = (...args) => execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token) {
  fail(
    "No GitHub token. Make one at https://github.com/settings/personal-access-tokens/new (only this repository,\n" +
      'Repository permissions → Contents: Read and write), then in PowerShell:\n  $env:GITHUB_TOKEN = "<the token>"',
  );
}
if (!existsSync(apk)) fail(`No signed APK for ${version} at ${apk}. Build it first: pnpm.cmd --filter @musike/mobile apk`);

// owner/name from the "origin" remote (https://github.com/owner/name(.git) or git@github.com:owner/name.git).
const origin = git("remote", "get-url", "origin");
const repo = origin.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
if (!repo) fail(`The origin remote isn't on GitHub: ${origin}`);

// The release's tag goes on the commit the APK was built from, which GitHub must already have.
const commit = git("rev-parse", "HEAD");
try {
  if (!git("branch", "-r", "--contains", commit)) throw new Error();
} catch {
  fail("This commit isn't pushed yet: push it first, so the release's tag points at code GitHub has.");
}

let notes = process.env.MUSIKE_NOTES?.trim();
if (!notes) {
  let previous = "";
  try {
    previous = git("describe", "--tags", "--abbrev=0", `${commit}^`);
  } catch {
    // No earlier tag: just the latest commit.
  }
  const log = git("log", "--no-merges", "--format=- %s", previous ? `${previous}..${commit}` : "-1", ...(previous ? [] : [commit]));
  const lines = log.split("\n").filter((l) => l && !/^- chore: version/i.test(l));
  // Long gaps between releases: the latest changes, not the whole history.
  notes = (lines.length > 25 ? [...lines.slice(0, 25), `- …and ${lines.length - 25} more`] : lines).join("\n") || `Musike ${version}`;
}

const api = async (url, init = {}) => {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...init.headers },
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  return { res, body };
};

// The release for this tag, made now or found from an earlier run.
let release;
{
  const made = await api(`https://api.github.com/repos/${repo}/releases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tag_name: tag, target_commitish: commit, name: `Musike ${version}`, body: notes, make_latest: "true" }),
  });
  if (made.res.ok) release = made.body;
  else if (made.res.status === 422) {
    const found = await api(`https://api.github.com/repos/${repo}/releases/tags/${tag}`);
    if (!found.res.ok) fail(`Couldn't make or find the release ${tag}: ${JSON.stringify(made.body?.errors ?? made.body)}`);
    release = found.body;
    console.log(`Release ${tag} already exists: adding the APK to it.`);
  } else fail(`GitHub refused the release (${made.res.status}): ${made.body?.message ?? ""}`);
}

// An APK of the same name from an earlier attempt is replaced.
const name = basename(apk);
for (const asset of release.assets ?? []) {
  if (asset.name === name) await api(`https://api.github.com/repos/${repo}/releases/assets/${asset.id}`, { method: "DELETE" });
}
console.log(`Uploading ${name} (${(statSync(apk).size / 1048576).toFixed(1)} MB)…`);
const uploaded = await api(`https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`, {
  method: "POST",
  headers: { "Content-Type": "application/vnd.android.package-archive" },
  body: readFileSync(apk),
});
if (!uploaded.res.ok) fail(`The upload failed (${uploaded.res.status}): ${uploaded.body?.message ?? ""}`);

console.log(`Published ${tag}: ${release.html_url}`);
console.log("Phones with Musike get it offered the next time the app starts (or from Settings → App updates).");
