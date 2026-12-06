# OpenTune vs Musike: what's worth bringing over

## Where these notes come from

- **Source:** a screen-by-screen read of OpenTune (justshivv/Opentune, main branch, December 2026). That covers about 150 UI files and the data code behind them.
- **Not checked:** OpenTune's docs site.
- **License:** OpenTune is GPL-3.0. These notes describe features, not code.

**Ratings used below**
- Effort: **S** = under a day, **M** = a few days, **L** = a week or more.
- Value: High, Med or Low.

## Already done from this review

- **Artist stats.**
  - **What's shown:**
    - The monthly audience under the artist's name, as YouTube Music words it ("153M monthly audience").
    - A grid with subscribers, total views, your plays of that artist and your listening time.
  - **OpenTune comparison:**
    - OpenTune shows subscribers and monthly listeners only, as two outlined pills under the bio.
    - It has no total views and no personal numbers.
  - **Where the numbers come from:** the raw artist page.
    - `header.musicImmersiveHeaderRenderer.monthlyListenerCount`
    - `subscriptionButton(2).subscribeButtonRenderer.*SubscriberCountText`
    - `musicDescriptionShelfRenderer.subheader` (views)

- **Built in the follow-up round (items 1–8 below):**
  - Artist page part two.
  - Library search plus a top artist card in Search.
  - Daylist, On repeat, Old favorites and Discover mixes. These go by artist and play time, because songs carry no genre here.
  - Share cards for a song, a playlist and Replay.
  - A smart playlist editor.
  - The remix sheet. Reverb, bass and 8D work in the browser and desktop app only.
  - NetEase and KuGou as lyrics sources, a source order with on/off, a per-song source picker, and long-press to re-sync.
  - The welcome artist picker.
- **Still open from those items:**
  - Paxsenix and YouTube-caption lyrics.
  - Pitch shift without a speed change.
  - Live song results while typing. Musike shows the library and the top artist instead.

## Top 10 to build next

1. **Artist page, part two.**
   - Shuffle and Radio buttons.
   - A "Latest release" card ("Single • 2026").
   - Rows for Featured on, Playlists and Fans also like. YouTube Music already sends these.
   - Effort S-M.
2. **Live search results while typing:** songs, artists and lists under the suggestions. Plus a **Library** search scope covering favorites, playlists and downloads. Effort M.
3. **On-device mixes.**
   - A **Daylist**: one mix that changes with the time of day and weekday, named from its genres.
   - Genre mixes and "Discover by genre", built from History. Musike's "Made for you" is only artist radio today.
   - Effort M.
4. **Share cards** for a song, a playlist and Replay. Reuse the lyric-card canvas and add Share to the song menu. Effort S-M.
5. **Smart playlist rule editor**, with presets and "save as playlist". Musike has 4 fixed smart lists today. Rules could cover:
   - plays within N days, or not played for N days;
   - new in the last N days;
   - liked or downloaded only;
   - artist contains;
   - sort and limit.
   - Effort M.
6. **Remix sheet.**
   - Controls: speed, **pitch**, reverb rooms, bass boost and 8D.
   - Presets: Slowed + reverb, Nightcore, Sped up, Daycore, Vaporwave.
   - Built with Web Audio. Check the Android native player path first.
   - Effort M.
7. **More lyrics sources and a per-song source picker.**
   - Add KuGou and NetEase (better for Asian songs), Paxsenix (Apple) and YouTube captions.
   - Let the user reorder or turn off sources.
   - Long-press a line to re-sync ("this is being sung now").
   - Effort M.
8. **Welcome screen.** On first launch, pick a few artists from the country's chart. Each pick adds similar artists, and the picks seed Home mixes. Effort M.
9. **Listen Together.** Rooms with a code or QR invite: the host controls playback, guests stay in sync, with text chat. Use Supabase Realtime, which Musike already depends on. OpenTune uses Nostr relays. Effort L, and the biggest differentiator.
10. **Quick wins, about S each:**
    - Spotify CSV import (Exportify).
    - "Not interested" for single songs.
    - Swipe a song row to queue it.
    - Pinned playlists.
    - Streak pills on Home.
    - A lyric preview and chorus marks on the seek bar.
    - Search inside Settings.
    - An offline banner.
    - Notifications for new releases from followed artists, and a list to manage them.

## Area by area

### Home
| OpenTune | Musike | Effort / value |
|---|---|---|
| Speed dial: most-played songs, albums and artists as a 3×3 grid | Partial (shortcuts, favorites) | S / Med |
| Daylist (by part of day and weekday, named from genres) | No | M / High |
| Daily mixes from history: per top artist, time of day, on repeat, old favourites | Partial (4 artist-radio mixes) | M / High |
| Genre mixes, "Discover by genre" | No | M / High |
| Quick picks (radio off the last song or followed artists) | Partial (Continue listening, charts) | S / Med |
| Rows reorder to what you play from; pull to refresh reshuffles | No | S-M / Med |
| Streak and milestone pills under the greeting | Partial (streak on Stats only) | S / Med |
| Drifting covers, festival greeting card, remote banners | No | S / Low |

### Search
| OpenTune | Musike | Effort / value |
|---|---|---|
| Live results while typing | Partial (text suggestions) | M / High |
| Sources: YouTube / Library / Add-ons | No library search | M / High |
| First result's stream fetched ahead, so a tap plays instantly | No | S-M / Med |
| Song identify | Yes | — |
| (Musike only) batch list search, paste a link, genres | Musike leads | — |

### Album and playlist pages
| OpenTune | Musike | Effort / value |
|---|---|---|
| Cover-tinted or blurred page background; full-screen cover | Partial | S-M / Med |
| Search inside a playlist | No | S / Med |
| Long-press Shuffle: smart shuffle mixes in similar songs | Partial (spreads artists only) | M / Med |
| "Add songs" sheet (search plus recent) | No | S / Med |
| Playlist picker shows how many songs are already in each playlist | Partial | S / Low |

### Library
| OpenTune | Musike | Effort / value |
|---|---|---|
| Playlists by source; pin to top; sort orders | Partial | S / Med |
| Smart playlist rule editor | Partial (4 fixed lists) | M / High |
| Smart downloads: favourites and today's mixes offline automatically (Wi-Fi, battery and size limits) | No | M / Med |
| Hide songs ("Not interested") as well as artists | Partial (artists and channels) | S / Med |
| Local music folder; Subsonic/Navidrome servers | No | M-L / Low |

### Player
| OpenTune | Musike | Effort / value |
|---|---|---|
| 8 layouts (Apple-like, Classic, Vinyl, Lyrics-first, Minimal, Cassette, Halo, Polaroid) | Partial (classic, vinyl, glow) | M each / Med |
| Backgrounds: mesh, gradient, echo glow, ambient lights | Partial (tint, black) | M / Med |
| Cover-change animations (flip, deck, cube…) and button designs | No | S-M / Low |
| Seek bar: lyric preview while scrubbing, song-part marks | Partial (wavy bar, Skip to chorus) | S / Med |
| Remix: pitch, reverb, bass, 8D, presets | Partial (speed) | M / High |
| Automix (beat-aware blend), skip silence | Partial (crossfade, gapless) | L / Med |
| YouTube comments sheet | No | M / Med |
| Credits from MusicBrainz/Apple: ISRC, genre, label, release date | Partial (stats, description) | M / Med |
| Animated covers (Apple motion art, Spotify Canvas) | No | M / Med |
| AutoEq headphone correction, 15-band graph | Partial (preset EQ) | M / Med |
| Quality badge, format and signal-path details | No | S / Low |

### Lyrics
| OpenTune | Musike | Effort / value |
|---|---|---|
| 11 sources, user order, on/off | Partial (5, fixed order) | M / High |
| Pick the source per song (all sources asked at once, choice remembered) | No | M / High |
| Animation styles: Fluid, Karaoke, Focus zoom, Minimal | Partial (glow, blur, word highlight) | S-M / Med |
| Long-press a line to re-sync | Partial (offset buttons) | S / Med |
| Translation | **Musike only** | — |

### Queue
| OpenTune | Musike | Effort / value |
|---|---|---|
| Swipe rows: play next, add to queue, remove | No | S / Med |
| Drag to reorder, multi-select | Yes | — |

### Settings
| OpenTune | Musike | Effort / value |
|---|---|---|
| Search across every setting; 11 categories | No search | S-M / Med |
| Import a font, app icon picker, page transitions, 35+ languages | Partial | S-M / Low-Med |

### Accounts and sync
| OpenTune | Musike | Effort / value |
|---|---|---|
| Google / YouTube Music sign-in, likes and playlist sync | No (own Supabase sync) | L / Med (fragile, terms-of-service risk) |
| Spotify connect (cookie) | Partial (link import) | L / Med (fragile) |
| Spotify CSV import (Exportify) | No | S / High |
| Last.fm with a built-in app key | Partial (needs your own key) | S / Med |

### Sharing
| OpenTune | Musike | Effort / value |
|---|---|---|
| Song share card, playlist collage card, Replay card | No | S-M / High |
| Opens Apple Music, Deezer and Tidal links | Partial (YouTube, Spotify) | M / Med |

### Replay and Wrapped
| OpenTune | Musike | Effort / value |
|---|---|---|
| Replay ranges: week, month, year, lifetime | Partial (month, year) | S / Low |
| Wrapped story: listening by hour, 12-month bars, longest run, listener type, ambient music, poster | Partial (Replay story) | M / Med |

### Radio, podcasts and audiobooks
| OpenTune | Musike | Effort / value |
|---|---|---|
| Radio: near you, genres, add a custom stream link | Partial | S / Med |
| Podcasts: subscribe, search, newest episodes, resume | Partial (chart, podcast page) | M / Med |
| LibriVox audiobooks | Partial (YouTube books) | M / Low |

### Devices
| OpenTune | Musike | Effort / value |
|---|---|---|
| Chromecast / DLNA | No | L / Med |
| Android Auto | No | M / Med |
| Phone as TV remote, device-linking hub | No | L / Low |
| Home-screen widget | Yes | — |

### Small polish
- **Notifications:** pill notifications that grow from a dot. Musike: Partial.
- **Scrolling:** logo pull-to-refresh and rubber-band overscroll. Musike: No.
- **Connection:** an offline banner. Musike: Partial.
- **After updating:** a "What's new" screen. Musike: Partial, it links to GitHub only.
- **New releases:** notifications for new releases and a manager for followed artists. Musike: Partial, a Home shelf only.

## Not recommended

- **Google or Spotify cookie sign-in:** it breaks often and goes against those services' terms.
- **Bit-perfect USB output and lossless add-ons:** these work in native Android code only.
- **TV remote, and a forced-update lock screen:** low value for Musike.

## Musike leads

Things Musike has that OpenTune doesn't:
- video mode with quality and chapters;
- a followed-channels feed;
- bookmarks in long tracks;
- batch list search;
- lyrics translation;
- Khmer;
- SponsorBlock undo.
