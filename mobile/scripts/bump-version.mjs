// Raises the app's version before each APK build, so every build installs as an update and shows its own number in
// Settings: 1.5.1 → 1.5.2 → … The Android versionCode comes from it (major·10000 + minor·100 + patch, see
// android/app/build.gradle), so the patch number stays below 100: after x.y.99 comes x.(y+1).0.
//
// Every package of the workspace carries the same version (root, web, server, desktop, mobile); all are updated.
// Skip it for a rebuild of the same version with MUSIKE_KEEP_VERSION=1.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const packages = ["package.json", "web/package.json", "server/package.json", "desktop/package.json", "mobile/package.json"];

const current = JSON.parse(readFileSync(join(repo, "mobile/package.json"), "utf8")).version;
if (process.env.MUSIKE_KEEP_VERSION === "1") {
  console.log(`Version kept at ${current}`);
  process.exit(0);
}

const [major, minor, patch] = current.split(".").map((n) => Number.parseInt(n, 10));
if ([major, minor, patch].some((n) => !Number.isInteger(n) || n < 0)) throw new Error(`Unexpected version "${current}"`);
const next = patch >= 99 ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;

for (const file of packages) {
  const path = join(repo, file);
  const text = readFileSync(path, "utf8");
  // Only the "version" line changes, so the files keep their own formatting and line endings.
  const updated = text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${next}$2`);
  if (updated === text) throw new Error(`No version found in ${file}`);
  writeFileSync(path, updated);
}
console.log(`Version ${current} → ${next}`);
