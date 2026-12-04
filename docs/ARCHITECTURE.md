# Musike: how it's built, and how to change it

A guide for working on this app yourself: what each part does, how a feature travels from YouTube to the screen, and
the steps to make, test and ship a change.

- [1. The big picture](#1-the-big-picture)
- [2. Where things live](#2-where-things-live)
- [3. One feature, end to end](#3-one-feature-end-to-end)
- [4. Data: tracks, library, sync](#4-data-tracks-library-sync)
- [5. Playback](#5-playback)
- [6. The interface](#6-the-interface)
- [7. Setting up a PC](#7-setting-up-a-pc)
- [8. The everyday change process](#8-the-everyday-change-process)
- [9. Recipes](#9-recipes)
- [10. Versions, builds and releases](#10-versions-builds-and-releases)
- [11. Rules that keep it working](#11-rules-that-keep-it-working)
- [12. When something breaks](#12-when-something-breaks)

---

## 1. The big picture

There is **one app**: the React web app in `web/`. Every platform shows that same app; what changes is where its
"backend" (search, library, streams) runs.

```mermaid
flowchart TB
  UI["web/ — the React app (same on every platform)"]

  subgraph PC["Web browser · Desktop (Electron) · Docker"]
    HTTP["lib/api.ts<br/>calls /api/... over HTTP"] --> SRV["server/ (Fastify)<br/>runs on a PC or server"]
    SRV --> YTDLP["yt-dlp + FFmpeg<br/>(streams)"]
  end

  subgraph PHONE["Android · iPhone (Capacitor)"]
    NAT["native/api.ts<br/>runs server/src code inside the app"] --> PLUG["Java / Swift plugins<br/>(playback, downloads, widget)"]
  end

  UI --> HTTP
  UI --> NAT
  SRV --> YT[("YouTube / YouTube Music")]
  NAT --> YT
  UI <--> SUPA[("Supabase<br/>sync between devices")]
```

The key idea: **on phones there is no server.** The build swaps `web/src/lib/api.ts` (HTTP calls) for
`web/src/native/api.ts`, which imports the very same functions from `server/src/` and runs them on the phone. Network
requests go through Capacitor's native HTTP, so YouTube sees the phone's own connection and there's no CORS problem.

So most features are written **once** in `server/src/` and work on the web, desktop, Android and iPhone.

---

## 2. Where things live

```
my-musike/
├─ server/src/        the "backend": talks to YouTube, keeps the library
│   app.ts            HTTP routes (/api/...) for the PC server
│   search.ts         search, suggestions, radio, details; withClient() = the youtubei.js client
│   browse.ts         genres, artists, albums
│   channels.ts       channel feeds, video radio
│   charts.ts         Popular now, Top podcasts, Audiobooks
│   playlists.ts      read a YouTube playlist (imports, podcast episodes)
│   identify.ts       song recognition (Shazam endpoint)
│   lyrics.ts         lyrics
│   library.ts        favorites, playlists, history, watch progress, channels (storage-agnostic)
│   directAudio.ts    stream URLs straight from YouTube's API (used by phones)
│   ytdlp.ts stream.ts tools.ts system.ts   PC only: yt-dlp, the stream proxy, finding tools
│   i18n.ts i18nKm.ts server-side messages (errors) in English and Khmer
│   types.ts          shared types: Track, Library, Progress...
│
├─ web/src/           the app everyone sees
│   App.tsx           routes (which view for which address) and the page frame
│   views/            pages: Home, Search, Library, History, Podcast, Channel, Album...
│   components/       pieces: TrackList, PlayerBar, NowPlaying, Controls, dialogs, menus...
│   player/player.ts  THE playback engine: queue, play/pause, seek, skip, resume, radio
│   stores/           app state (zustand): library, sync, appearance, popular, downloads, ui...
│   lib/              api.ts (HTTP backend), apiTypes.ts (the backend contract), types.ts, routes.ts, format.ts
│   native/           phone-only: api.ts (in-app backend), streams, downloads, media controls, storage
│   i18n/             en.ts (source) and km.ts (Khmer) — every text in the UI
│   tv/               Android TV remote navigation
│
├─ mobile/            Capacitor wrapper for the phones
│   android/app/src/main/java/app/musike/android/
│       PlaybackService.java       background playback, notification, lock-screen buttons
│       MusikePlaybackPlugin.java  JS ⇄ PlaybackService bridge
│       MusikeDownloadPlugin.java  offline downloads
│       MusikeWidget.java          home-screen widget
│   ios/App/App/                   the same jobs in Swift (MusikePlayback, MusikeAudio, MusikeDownload, MusikeYouTube...)
│   scripts/                       bump-version, build-apk, build-ipa
│   streaming.json                 which YouTube clients phones use for streams (read remotely, no app update needed)
│
├─ desktop/           Electron: a window around the web app plus a built-in server
├─ supabase/schema.sql  the sync database table and its access rules
├─ .github/workflows/   Build Android, Build iOS, Release (tags), Docker
└─ docs/                this guide, design system, UX benchmark
```

**Tech:** TypeScript everywhere · React 19 · Vite · Tailwind CSS 4 · zustand · React Router · Phosphor icons ·
Fastify · youtubei.js · Capacitor 8 · Electron · pnpm workspaces.

---

## 3. One feature, end to end

"Popular now" on Home is a good map of the layers. A new feature that needs data from YouTube follows the same path:

| # | Layer | File | What it does |
|---|---|---|---|
| 1 | Backend function | `server/src/charts.ts` → `popular(gl, lang)` | Asks YouTube Music for the chart, returns `{ country, title, tracks }`. Caches for an hour. |
| 2 | Shared type | `server/src/types.ts` **and** `web/src/lib/types.ts` → `Popular` | The shape both sides agree on (the two files are kept identical by hand). |
| 3 | Contract | `web/src/lib/apiTypes.ts` → `MusikeApi.popular()` | The list of everything a backend must offer. TypeScript fails if a backend misses one. |
| 4 | PC route | `server/src/app.ts` → `GET /api/popular` | Exposes the function over HTTP for web/desktop. |
| 5 | Web backend | `web/src/lib/api.ts` → `popular: (c) => request(...)` | Calls that route. |
| 6 | Phone backend | `web/src/native/api.ts` → `popular: (c) => call(() => popular(c, getLang()))` | Calls the function directly, in the app. |
| 7 | State | `web/src/stores/popular.ts` | Remembers the chosen country and the loaded charts. |
| 8 | Screen | `web/src/views/Home.tsx` → `PopularShelf` | Draws the chips and cards; `tap(tracks, i)` plays. |
| 9 | Texts | `web/src/i18n/en.ts` **and** `km.ts` → `home.popular`... | Every visible word, in both languages. |

If a feature is UI-only (a new button, a filter), you only touch layers 7–9. If it's phone-only hardware (widget,
lock screen), you touch `native/` and the Java/Swift plugins.

---

## 4. Data: tracks, library, sync

**`Track`** (`types.ts`) is the unit everywhere: `id` (YouTube video id), `title`, `artist`, `duration`, `thumb`/`art`,
`kind` (`"song"` from YouTube Music or `"video"` from YouTube), plus optional album/artist/channel ids.

**The library** (`server/src/library.ts`) holds:

| Part | Notes |
|---|---|
| `favorites`, `playlists` | user collections |
| `history` | last 500 plays, each with `playedAt` |
| `progress` | how far each video was watched (last 1000); drives the red bar, "X min left", resume and Continue listening |
| `channels` | followed channels |

`library.ts` doesn't know where it's saved. It's given a **storage**:

- PC server: `libraryFile.ts` → `data/library.json` (written atomically).
- Phones: `native/storage.ts` → a file in the app's private storage.

On the web side, `stores/library.ts` keeps a copy in memory for the screens and calls the backend on each change.

**Sync** (`stores/sync.ts` + Supabase): when signed in, each account has one cloud copy of the library and some
settings. On start, on return to the app and a few seconds after changes, the device uploads, downloads or merges.
The table and its security rules are in `supabase/schema.sql`. Downloads never sync.

**Per-device settings** (accent, Home sections, chart country, history paused) live in `localStorage`, not the library.

---

## 5. Playback

`web/src/player/player.ts` is the engine. Its store (`usePlayer`) holds the queue, the current index, status,
position, speed, skip seconds, radio and so on. Main actions:

| Action | Behaviour |
|---|---|
| `tap(list, i)` | what a row click does: pause/resume if it's the current track, otherwise play from `i` |
| `playList`, `playTrack`, `jumpTo` | start or change the queue |
| `skipBy(±1)` | jump back/ahead by `skipSeconds` |
| `saveProgress` | every 15 s, on pause and at the end: saves watch progress for every video |
| radio | when the queue runs out it asks `api.radio(track)` for more |

Where the sound comes from:

- **PC:** `streamSource()` → the server resolves the stream with yt-dlp and proxies it (`stream.ts`).
- **Phones:** `native/streams.ts` → asks YouTube from the phone (`directAudio.ts`, or Swift `MusikeYouTube` first on
  iOS). Which YouTube "clients" to try comes from `mobile/streaming.json` on GitHub, so a YouTube change can often be
  fixed by editing that file without a new app.

Outside the app (notification, lock screen, headphones, widget): the player calls `systemMedia.setTrack/setState`
(`native/media.ts`) → `MusikePlaybackPlugin` → `PlaybackService` (Android) or `MusikePlayback.swift` (iOS). Buttons
pressed there come back through `onAction` (play, pause, next, rewind...).

---

## 6. The interface

- **Pages** are in `views/`, routed in `App.tsx`; addresses come from `lib/routes.ts` (`paths.podcast(id)` etc.).
- **Lists of tracks** use `components/TrackList.tsx` (rows with watched bar, menu, favorite). Use it instead of
  drawing rows yourself; you get the ⋯ menu (`TrackMenu.tsx`), downloads and watched labels for free.
- **Data from the backend in a page:** `useRemote(key, loader)` (`hooks/useRemote.ts`) for simple loads; a zustand store
  in `stores/` when several screens share it or it must survive navigation.
- **Styling:** Tailwind classes with the app's colour tokens (`bg-surface-2`, `text-fg-2`, `bg-accent`, `text-danger`...)
  defined in `styles.css`. Don't hard-code colours; that keeps light/dark themes and custom accents working.
  Look and spacing rules: `docs/design-system.md`.
- **Phone vs desktop:** `md:` prefixes are the desktop layout; without a prefix is the phone. Check both.
- **Texts:** never type words in a component. Add a key in `i18n/en.ts`, then the same key in `km.ts` (TypeScript
  refuses to build if Khmer is missing one). Use with `const t = useT(); t.home.popular`.

---

## 7. Setting up a PC

Once per computer:

1. **Node.js 22** and **pnpm 10** (`npm i -g pnpm`).
2. **Android Studio** (gives the JDK and the Android SDK).
3. **Git**, with the repo cloned to `C:\xampp\htdocs\my-musike` and remotes:
   `origin` = your fork (`channsoung/mg-musike`), `upstream` = the original (`Ernani1234/musike`).
4. `pnpm install` in the repo.
5. The signing files (never commit them; they're in `.gitignore`):
   `mobile/android/musike-release.jks` and `mobile/android/keystore.properties`. **Back them up somewhere safe.**
   Lose the key and phones can't update the app any more; you'd have to uninstall (and lose downloads) to install a
   build signed with a new key.
6. Optional for playback on the PC: yt-dlp, Deno, FFmpeg (Settings in the desktop app can install them).

There's no Mac here: iPhone builds run on GitHub (see §10).

---

## 8. The everyday change process

```mermaid
flowchart LR
  A["1 branch"] --> B["2 code"] --> C["3 run & test<br/>pnpm dev"] --> D["4 typecheck"] --> E["5 build APK<br/>try on phone"] --> F["6 commit & push"] --> G["7 merge to main"]
```

1. **Start a branch from an up-to-date main**
   ```powershell
   git switch main; git pull; git switch -c feat/my-change
   ```
2. **Make the change** (see recipes below).
3. **Run it on the PC**
   ```powershell
   pnpm dev
   ```
   Opens the server on :4180 and the app on http://localhost:5173 (also reachable from your phone on the same Wi-Fi at
   the "Network" address it prints). Edits reload by themselves. Without yt-dlp on the PC, playing fails there; that
   doesn't mean the phone will fail. Use the browser's phone-size view (F12 → device toolbar) to check the phone layout.
4. **Typecheck everything** (catches missing translations and broken contracts)
   ```powershell
   pnpm -r typecheck
   ```
5. **Build the Android app and try it**
   ```powershell
   $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; $env:PATH = "$env:JAVA_HOME\bin;$env:PATH"; pnpm --filter @musike/mobile apk
   ```
   This raises the version (1.5.15 → 1.5.16) and writes `release\Musike-Setup-<version>-Android.apk`. Copy it to the
   phone and open it; it installs as an update. Rebuilding without a new number: set `$env:MUSIKE_KEEP_VERSION = "1"`.
6. **Commit and push**
   ```powershell
   git add -A; git commit -m "feat: what changed (1.5.16)"; git push -u origin feat/my-change
   ```
   Don't commit the `.idea` folder or the two `capacitor*.gradle` files Android Studio rewrites (line endings only).
7. **Merge into main** when happy
   ```powershell
   git switch main; git merge --ff-only feat/my-change; git push
   ```
   (If `--ff-only` refuses, main moved on: `git merge feat/my-change` instead, or open a pull request on GitHub.)

**iPhone:** after pushing, GitHub → Actions → **Build iOS** → Run workflow on your branch → download the `.ipa` from
the run → install with SideStore/AltStore/Sideloadly.

**Taking updates from the original project:** `git fetch upstream; git merge upstream/main` on a branch, fix any
conflicts, test as above.

---

## 9. Recipes

### Change a text or translation
Edit the key in `web/src/i18n/en.ts` and `km.ts`. Find where it's used with a search for `t.section.key`.

### Add a setting
1. Per device: add a field to `stores/appearance.ts` (default + type; `cleanAppearance` keeps it) or a small
   `localStorage` value in the relevant store. Synced across devices: look at how `skipSeconds` is handled in
   `stores/sync.ts`.
2. Add the control in `components/SettingsDialog.tsx` or `CustomizeSection.tsx`.

### Add a Home shelf or a Home category
`views/Home.tsx`: write a small component (see `PopularShelf`, `PodcastShelf`, `AudiobookShelves`), then show it in the
`Home()` body under the right `category` condition. New category: add it to `CATEGORIES` and to
`home.categories` in both language files.

### Add something that needs YouTube data
Follow the 9 layers of §3. Tips:
- Use `withClient((yt) => ...)` from `search.ts` for youtubei.js; `search(q, "song" | "video" | "youtube")` for searches.
- To explore what YouTube returns, write a throw-away script in `server/scripts/_probe.ts`, run it with
  `npx tsx scripts/_probe.ts` from `server/`, then delete it.
- Cache results that don't change by the minute (charts: 1 h, podcasts: 6 h) so Home stays fast.

### Add a page
Create `views/MyPage.tsx`, add a `paths.myPage` in `lib/routes.ts` and a `<Route>` in `App.tsx`. Copy the header
pattern from `Album.tsx` or `Podcast.tsx`.

### Change playback behaviour
`player/player.ts`. Test the logic in the browser console on the dev server:
`const { usePlayer } = await import("/src/player/player.ts")`, then call actions and read `usePlayer.getState()`.

### Change the notification, lock screen or widget
Android: `PlaybackService.java` (+ `MusikePlaybackPlugin.java` for new values sent from JS, + `res/` for icons and
strings). iOS: `MusikePlayback.swift`. The JS side is `native/media.ts` and the `SystemMedia` type in `apiTypes.ts`.
These can only be tested on a phone build.

### YouTube broke playback on phones
First try editing `mobile/streaming.json` (client order) and pushing to main: phones pick it up without an update.
If parsing broke (search/charts empty), update youtubei.js in `server/package.json` (`pnpm --filter @musike/server up youtubei.js`) and rebuild.

---

## 10. Versions, builds and releases

- **One version for everything**, stored in all five `package.json` files. `pnpm --filter @musike/mobile apk` raises the
  last number before building (`mobile/scripts/bump-version.mjs`). Android's internal version code is
  `major·10000 + minor·100 + patch`, so the patch stops at 99 (after 1.5.99 comes 1.6.0, automatically).
- **Commit the version bump** with your change, so GitHub builds show the same number.
- **Signing:** every APK must be signed with the same key (`musike-release.jks`). Locally it's read from
  `keystore.properties`; on GitHub from the repository secrets `MUSIKE_KEYSTORE_BASE64`, `MUSIKE_KEYSTORE_PASSWORD`,
  `MUSIKE_KEY_ALIAS`, `MUSIKE_KEY_PASSWORD`.

GitHub workflows (`.github/workflows/`), started from the **Actions** tab:

| Workflow | When | Produces |
|---|---|---|
| Build Android | by hand, any branch | signed APK (artifact, 30 days), version as committed |
| Build iOS | by hand, any branch | unsigned `.ipa` for sideloading |
| Release | pushing a tag `v1.6.0` | every download (Windows, macOS, Linux, Android, iOS) in a draft GitHub release |
| Docker | pushing a tag, or by hand | the server image |

---

## 11. Rules that keep it working

1. **Server code must run on phones too.** Anything in `server/src/` imported by `native/api.ts` can't use Node-only
   things (`fs`, `child_process`, `process.env`...). Only `config.ts` and `ytdlp.ts` have phone replacements
   (`web/src/native/shims/`). Use `fetch`/youtubei.js and pure TypeScript; storage goes through the `LibraryStorage`
   interface.
2. **Both backends, always.** A new method in `MusikeApi` must be added to `lib/api.ts` *and* `native/api.ts`;
   `pnpm -r typecheck` tells you if one is missing.
3. **Types are duplicated** in `server/src/types.ts` and `web/src/lib/types.ts`. Change both.
4. **Every text in both languages.**
5. **Never commit secrets:** the `.jks`, `keystore.properties`, `local.properties`. (The Supabase key in the app is the
   public one, by design.)
6. **Line endings:** files are CRLF on this PC; git converts them. The "LF will be replaced by CRLF" warnings are harmless.
7. **Test on a phone before merging** anything touching `native/`, Java or Swift: the browser can't run those parts.

---

## 12. When something breaks

| Symptom | Likely cause → fix |
|---|---|
| `pnpm -r typecheck` says a property is missing in `km.ts` | Added an English text only → add the Khmer key. |
| Typecheck: object literal may only specify known properties / missing in `MusikeApi` | Contract changed → update `apiTypes.ts`, `lib/api.ts` and `native/api.ts` together. |
| Dev server shows errors about `/api/...` ECONNREFUSED | The server half was still starting → reload the page. |
| Everything plays on the phone but not on `localhost` | yt-dlp/Deno aren't installed on the PC; expected. |
| APK won't install over the old one ("conflicts with an existing package") | Built without the signing key (`-unsigned` in the name) or with another key → check `keystore.properties` / secrets. |
| APK installs but shows the old version number | Built with `MUSIKE_KEEP_VERSION=1` → build again normally. |
| Gradle can't find Java or the SDK | Set `JAVA_HOME` / `ANDROID_HOME` as in step 5 of §8. |
| Search or charts suddenly empty everywhere | YouTube changed its pages → update youtubei.js; check with a probe script. |
| Phones can't play, PC can | Stream client blocked → edit `mobile/streaming.json`, push to main. |
| Sync doesn't bring changes | Signed out, or the other device hasn't synced yet; it syncs on start and on return to the app. |
