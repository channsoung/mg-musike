import {
  DiscordLogoIcon,
  HardDrivesIcon,
  MicrophoneStageIcon,
  ShuffleIcon,
  ArrowClockwiseIcon,
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  DownloadSimpleIcon,
  MoonIcon,
  ProhibitIcon,
  SunIcon,
  TranslateIcon,
  VinylRecordIcon,
  WarningCircleIcon,
  WaveformIcon,
} from "@phosphor-icons/react";
import { CaretDownIcon, CaretUpIcon } from "@phosphor-icons/react";
import { useLyricSources } from "../stores/lyricSources";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LANGUAGES, useI18n, useT, type Lang } from "../i18n";
import { capabilities, deviceExtras, type Channel } from "../lib/api";
import { formatBytes } from "../stores/downloads";
import { discordAvailable, useDiscord } from "../stores/discord";
import { cn } from "../lib/format";
import { CROSSFADES, SKIPS, usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";
import { useExplicit } from "../stores/explicit";
import { usePlayback } from "../stores/playback";
import { COVER_STYLES, LYRIC_ALIGNS, LYRIC_SIZES, TRANSLATE_TO, useLook, type CoverStyle, type LyricAlign, type LyricSize } from "../stores/look";
import { useSystem } from "../stores/system";
import { useUi } from "../stores/ui";
import { BackupSection } from "./BackupSection";
import { SyncSection } from "./SyncSection";
import { ScrobbleSection } from "./ScrobbleSection";
import { SoundSection } from "./SoundSection";
import { AccentPicker, LayoutSection, SwitchRow } from "./CustomizeSection";
import { Modal } from "./Modal";
import { AppUpdateSection } from "./AppUpdate";

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, ReactNode][];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-surface-1 p-1 ring-1 ring-line">
      {options.map(([v, content]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors duration-200",
            value === v ? "bg-surface-4 text-fg shadow-[inset_0_1px_0_var(--highlight)]" : "text-fg-2 hover:text-fg",
          )}
        >
          {content}
        </button>
      ))}
    </div>
  );
}

/** The player's cover (as it is, a record, a glow), its rippling progress bar, and explicit songs. */
function PlayerLookSection() {
  const t = useT();
  const cover = useLook((s) => s.cover);
  const wavy = useLook((s) => s.wavy);
  const tint = useLook((s) => s.tint);
  const black = useLook((s) => s.black);
  const calm = useLook((s) => s.calm);
  const haptics = useLook((s) => s.haptics);
  const setLook = useLook((s) => s.set);
  const hideExplicit = useExplicit((s) => s.hide);
  const setHideExplicit = useExplicit((s) => s.setHide);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <VinylRecordIcon size={14} /> {t.look.title}
      </h3>
      <Segmented
        label={t.look.cover}
        value={cover}
        onChange={(v) => setLook({ cover: v })}
        options={COVER_STYLES.map((c): [CoverStyle, ReactNode] => [c, t.look.covers[c]])}
      />
      <div className="flex flex-col divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
        <SwitchRow label={t.look.wavy} body={t.look.wavyBody} checked={wavy} onChange={(v) => setLook({ wavy: v })} />
        <SwitchRow label={t.look.tint} body={t.look.tintBody} checked={tint} onChange={(v) => setLook({ tint: v })} />
        <SwitchRow label={t.look.black} body={t.look.blackBody} checked={black} onChange={(v) => setLook({ black: v })} />
        <SwitchRow label={t.look.calm} body={t.look.calmBody} checked={calm} onChange={(v) => setLook({ calm: v })} />
        {CAN_BUZZ && <SwitchRow label={t.look.haptics} body={t.look.hapticsBody} checked={haptics} onChange={(v) => setLook({ haptics: v })} />}
        <SwitchRow label={t.explicit.hide} body={t.explicit.hideBody} checked={hideExplicit} onChange={setHideExplicit} />
      </div>
    </section>
  );
}

/** Phones that can buzz (a touch screen with the Vibration API). */
const CAN_BUZZ = typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;

/** How lyrics read: text size, alignment, a glow on the sung line, the others blurred. */
function LyricsLookSection() {
  const t = useT();
  const size = useLook((s) => s.lyricSize);
  const align = useLook((s) => s.lyricAlign);
  const glow = useLook((s) => s.lyricGlow);
  const blur = useLook((s) => s.lyricBlur);
  const words = useLook((s) => s.lyricWords);
  const hidePlayer = useLook((s) => s.lyricHidePlayer);
  const preview = useLook((s) => s.lyricPreview);
  const to = useLook((s) => s.lyricTranslateTo);
  const lang = useI18n((s) => s.lang);
  const setLook = useLook((s) => s.set);
  const names = useMemo(() => {
    try {
      const d = new Intl.DisplayNames([lang], { type: "language" });
      return (code: string) => d.of(code) ?? code;
    } catch {
      return (code: string) => code;
    }
  }, [lang]);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <MicrophoneStageIcon size={14} /> {t.look.lyrics}
      </h3>
      <Segmented
        label={t.look.lyricSize}
        value={size}
        onChange={(v) => setLook({ lyricSize: v })}
        options={LYRIC_SIZES.map((c): [LyricSize, ReactNode] => [c, t.look.sizes[c]])}
      />
      <Segmented
        label={t.look.lyricAlign}
        value={align}
        onChange={(v) => setLook({ lyricAlign: v })}
        options={LYRIC_ALIGNS.map((c): [LyricAlign, ReactNode] => [c, t.look.aligns[c]])}
      />
      <div className="flex flex-col divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
        <SwitchRow label={t.look.lyricGlow} body={t.look.lyricGlowBody} checked={glow} onChange={(v) => setLook({ lyricGlow: v })} />
        <SwitchRow label={t.look.lyricBlur} body={t.look.lyricBlurBody} checked={blur} onChange={(v) => setLook({ lyricBlur: v })} />
        <SwitchRow label={t.look.lyricWords} body={t.look.lyricWordsBody} checked={words} onChange={(v) => setLook({ lyricWords: v })} />
        <SwitchRow label={t.look.lyricHidePlayer} body={t.look.lyricHidePlayerBody} checked={hidePlayer} onChange={(v) => setLook({ lyricHidePlayer: v })} />
        <SwitchRow label={t.look.lyricPreview} body={t.look.lyricPreviewBody} checked={preview} onChange={(v) => setLook({ lyricPreview: v })} />
        <label className="flex items-center justify-between gap-3 px-4 py-3">
          <span className="text-sm font-medium">{t.look.translateTo}</span>
          <select
            value={to}
            onChange={(e) => setLook({ lyricTranslateTo: e.target.value })}
            className="h-9 max-w-[50%] rounded-[10px] bg-surface-3 px-2 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {TRANSLATE_TO.map((code) => (
              <option key={code} value={code}>
                {code ? names(code) : `${t.look.appLanguage} (${names(lang)})`}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

/** Where lyrics come from: the sources in your order, each one on or off (stores/lyricSources.ts). */
function LyricSourcesSection() {
  const t = useT();
  const order = useLyricSources((s) => s.order);
  const off = useLyricSources((s) => s.off);
  const move = useLyricSources((s) => s.move);
  const toggle = useLyricSources((s) => s.toggle);
  const resetOrder = useLyricSources((s) => s.resetOrder);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center justify-between gap-1.5 text-xs font-medium text-fg-3">
        <span className="flex items-center gap-1.5">
          <MicrophoneStageIcon size={14} /> {t.lyricSources.title}
        </span>
        <button type="button" onClick={resetOrder} className="text-xs font-medium text-accent-text">
          {t.lyricSources.reset}
        </button>
      </h3>
      <p className="text-xs text-fg-2">{t.lyricSources.body}</p>
      <ol className="flex flex-col divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
        {order.map((source, i) => (
          <li key={source} className="flex items-center gap-2 px-2 py-1">
            <span className="w-5 text-center text-xs text-fg-3 tabular-nums">{i + 1}</span>
            <span className={cn("flex-1 truncate text-sm font-medium", off.includes(source) && "text-fg-3 line-through")}>{source}</span>
            <button type="button" aria-label={t.lyricSources.up(source)} disabled={i === 0} onClick={() => move(source, -1)} className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-surface-3 disabled:opacity-30">
              <CaretUpIcon size={16} />
            </button>
            <button type="button" aria-label={t.lyricSources.down(source)} disabled={i === order.length - 1} onClick={() => move(source, 1)} className="grid size-8 place-items-center rounded-full text-fg-2 hover:bg-surface-3 disabled:opacity-30">
              <CaretDownIcon size={16} />
            </button>
            <input type="checkbox" checked={!off.includes(source)} onChange={() => toggle(source)} aria-label={t.lyricSources.use(source)} className="size-4 accent-[var(--color-accent)]" />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** How far ⟲ / ⟳ jump. */
function SkipSection() {
  const t = useT();
  const seconds = usePlayer((s) => s.skipSeconds);
  const setSkipSeconds = usePlayer((s) => s.setSkipSeconds);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <ArrowClockwiseIcon size={14} /> {t.settings.skip}
      </h3>
      <Segmented
        label={t.settings.skip}
        value={String(seconds)}
        onChange={(v) => setSkipSeconds(Number(v))}
        options={SKIPS.map((s): [string, ReactNode] => [String(s), t.settings.seconds(s)])}
      />
      <p className="text-xs text-fg-3">{t.settings.skipBody}</p>
    </section>
  );
}

/** Shuffle that spreads artists out, radio without repeats, Skip to chorus. */
function PlaybackPrefsSection() {
  const t = useT();
  const smart = usePlayback((s) => s.smartShuffle);
  const noRepeats = usePlayback((s) => s.noRepeats);
  const chorus = usePlayback((s) => s.chorus);
  const resume = usePlayback((s) => s.resumeOnHeadphones);
  const zero = usePlayback((s) => s.pauseAtZero);
  const setPlayback = usePlayback((s) => s.set);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <ShuffleIcon size={14} /> {t.playback.title}
      </h3>
      <div className="flex flex-col divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
        <SwitchRow label={t.playback.smartShuffle} body={t.playback.smartShuffleBody} checked={smart} onChange={(v) => setPlayback({ smartShuffle: v })} />
        <SwitchRow label={t.playback.noRepeats} body={t.playback.noRepeatsBody} checked={noRepeats} onChange={(v) => setPlayback({ noRepeats: v })} />
        <SwitchRow label={t.playback.chorus} body={t.playback.chorusBody} checked={chorus} onChange={(v) => setPlayback({ chorus: v })} />
        {deviceExtras && (
          <>
            <SwitchRow label={t.playback.resume} body={t.playback.resumeBody} checked={resume} onChange={(v) => setPlayback({ resumeOnHeadphones: v })} />
            <SwitchRow label={t.playback.zero} body={t.playback.zeroBody} checked={zero} onChange={(v) => setPlayback({ pauseAtZero: v })} />
          </>
        )}
      </div>
    </section>
  );
}

/** Desktop: the song you play as your Discord status. */
function DiscordSection() {
  const t = useT();
  const on = useDiscord((s) => s.on);
  const setOn = useDiscord((s) => s.setOn);
  if (!discordAvailable) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <DiscordLogoIcon size={14} /> Discord
      </h3>
      <div className="flex flex-col divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
        <SwitchRow label={t.discord.show} body={t.discord.showBody} checked={on} onChange={setOn} />
      </div>
    </section>
  );
}

/** Android: how much the app's cache holds, and a button to empty it (downloads stay). */
function StorageSection() {
  const t = useT();
  const [bytes, setBytes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void deviceExtras?.cacheSize().then(setBytes).catch(() => {});
  }, []);
  if (!deviceExtras) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <HardDrivesIcon size={14} /> {t.storage.title}
      </h3>
      <div className="flex items-center justify-between gap-3 rounded-[16px] bg-surface-1 p-4 ring-1 ring-line">
        <span className="min-w-0">
          <span className="block text-sm font-medium">{t.storage.cache}</span>
          <span className="block text-xs text-fg-2">{bytes === null ? t.common.loading : t.storage.cacheBody(formatBytes(bytes))}</span>
        </span>
        <button
          type="button"
          disabled={busy || !bytes}
          onClick={async () => {
            setBusy(true);
            try {
              await deviceExtras!.clearCache();
              setBytes(await deviceExtras!.cacheSize());
            } finally {
              setBusy(false);
            }
          }}
          className="h-9 shrink-0 rounded-full bg-surface-3 px-4 text-sm font-medium hover:bg-surface-4 disabled:opacity-50"
        >
          {t.storage.clear}
        </button>
      </div>
    </section>
  );
}

/** Crossfade and gapless: how one song turns into the next. */
function TransitionSection() {
  const t = useT();
  const crossfade = usePlayer((s) => s.crossfade);
  const setCrossfade = usePlayer((s) => s.setCrossfade);
  const gapless = usePlayer((s) => s.gapless);
  const setGapless = usePlayer((s) => s.setGapless);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <WaveformIcon size={14} /> {t.settings.between}
      </h3>
      <Segmented
        label={t.settings.crossfade}
        value={String(crossfade)}
        onChange={(v) => setCrossfade(Number(v))}
        options={CROSSFADES.map((s): [string, ReactNode] => [String(s), s ? t.settings.seconds(s) : t.settings.off])}
      />
      <p className="text-xs text-fg-3">{t.settings.crossfadeBody}</p>
      <div className="rounded-[16px] bg-surface-1 ring-1 ring-line">
        <SwitchRow label={t.settings.gapless} body={t.settings.gaplessBody} checked={gapless} onChange={setGapless} />
      </div>
    </section>
  );
}

/** Artists and channels kept out of recommendations, each with a way back. */
function BlockedSection() {
  const t = useT();
  const blocked = useLibrary((s) => s.blocked);
  const unblock = useLibrary((s) => s.unblock);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
        <ProhibitIcon size={14} /> {t.blocked.title}
      </h3>
      {blocked.length ? (
        <ul className="divide-y divide-line rounded-[16px] bg-surface-1 ring-1 ring-line">
          {blocked.map((b) => (
            <li key={b.key} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{b.name}</span>
                <span className="block text-xs text-fg-2">{b.kind === "channel" ? t.blocked.kindChannel : t.blocked.kindArtist}</span>
              </span>
              <button type="button" onClick={() => unblock(b.key)} className="h-8 shrink-0 rounded-full bg-surface-3 px-3 text-xs font-medium hover:bg-surface-4">
                {t.blocked.undo}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-fg-3">{blocked.length ? t.blocked.body : t.blocked.empty}</p>
    </section>
  );
}

function Dependency({ name, role, path, fix }: { name: string; role: string; path: string | null; fix: string }) {
  const t = useT();
  return (
    <li className="flex items-center gap-3 py-2.5" title={path ?? undefined}>
      {path ? (
        <CheckCircleIcon size={20} weight="fill" className="shrink-0 text-accent-text" />
      ) : (
        <WarningCircleIcon size={20} weight="fill" className="shrink-0 text-danger" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{name}</span>
        <span className="block text-xs text-fg-2">
          {path ? (
            role
          ) : (
            <>
              {t.settings.depMissingBefore} <code className="font-mono text-fg">{fix}</code> {t.settings.depMissingAfter}
            </>
          )}
        </span>
      </span>
    </li>
  );
}

export function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen);
  const setOpen = useUi((s) => s.setSettingsOpen);
  const theme = useUi((s) => s.theme);
  const setTheme = useUi((s) => s.setTheme);
  const { info, status, load, update } = useSystem();
  const [channel, setChannel] = useState<Channel>("stable");
  const logBox = useRef<HTMLPreElement>(null);
  const t = useT();
  const lang = useI18n((s) => s.lang);
  const setLang = useI18n((s) => s.setLang);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  useEffect(() => {
    if (info) setChannel(info.ytdlp.channel);
  }, [info?.ytdlp.channel]);

  const job = info?.job;
  const running = job?.status === "running";

  useEffect(() => {
    logBox.current?.scrollTo({ top: logBox.current.scrollHeight });
  }, [job?.log.length]);

  const y = info?.ytdlp;
  const missing = !!info && !y?.path;
  const switching = !!y?.version && channel !== y.channel;
  const target = y?.latest[channel];

  let action: string;
  if (running) action = job?.kind === "install" ? t.settings.installing : t.settings.updating;
  else if (missing) action = t.settings.install;
  else if (switching) action = channel === "nightly" ? t.settings.toNightly : t.settings.toStable;
  else if (y?.updateAvailable && target) action = t.settings.updateTo(target);
  else action = t.settings.check;

  const chip = !info ? null : missing ? (
    <span className="rounded-full bg-danger/15 px-2.5 py-1 text-xs font-medium text-danger">{t.settings.chipMissing}</span>
  ) : y?.updateAvailable ? (
    <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-text">{t.settings.chipUpdate}</span>
  ) : (
    <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs font-medium text-fg-2">{t.settings.chipOk}</span>
  );

  return (
    <Modal open={open} onClose={() => setOpen(false)} title={t.settings.title}>
      {/* Side padding keeps outset rings and the scrollbar from clipping the cards' edges. */}
      <div className="scroll-area -mx-2 flex max-h-[70dvh] flex-col gap-5 overflow-y-auto px-2 pb-1">

        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-fg-3">{t.settings.appearance}</h3>
          <Segmented
            label={t.settings.theme}
            value={theme}
            onChange={setTheme}
            options={[
              ["dark", <><MoonIcon size={15} /> {t.settings.dark}</>],
              ["light", <><SunIcon size={15} /> {t.settings.light}</>],
            ]}
          />
          <AccentPicker />
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-fg-3">
            <TranslateIcon size={14} /> {t.settings.language}
          </h3>
          <Segmented
            label={t.settings.language}
            value={lang}
            onChange={setLang}
            options={LANGUAGES.map(({ id, name }): [Lang, ReactNode] => [id, <span lang={id}>{name}</span>])}
          />
        </section>

        <PlayerLookSection />
          <LyricsLookSection />
          <LyricSourcesSection />

        <SoundSection />
        <SkipSection />
        <TransitionSection />
          <PlaybackPrefsSection />
        <BlockedSection />

        <LayoutSection />

        <ScrobbleSection />
        <DiscordSection />
        <StorageSection />
        <AppUpdateSection />

        <SyncSection />

        <BackupSection />

        {capabilities.engineSettings && (
        <section className="flex flex-col gap-3">
          <h3 className="text-xs font-medium text-fg-3">{t.settings.engine}</h3>

          <div className="flex flex-col gap-4 rounded-[16px] bg-surface-1 p-4 ring-1 ring-line">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold tracking-tight">yt-dlp</p>
                <p className="font-mono text-[13px] text-fg-2 tabular-nums">
                  {status === "loading" && !info ? t.settings.checking : y?.version ?? t.settings.noVersion}
                  {y?.version && <span className="text-fg-3"> · {y.channel === "nightly" ? t.settings.nightly : t.settings.stable}</span>}
                </p>
              </div>
              {chip}
            </div>

            <p className="text-sm text-fg-2">
              {t.settings.engineBody}
            </p>

            {!missing && (
              <div className="flex flex-col gap-1.5">
                <Segmented
                  label={t.settings.channel}
                  value={channel}
                  onChange={setChannel}
                  options={[
                    ["stable", t.settings.stableOption],
                    ["nightly", t.settings.nightlyOption],
                  ]}
                />
                <p className="px-1 text-xs text-fg-3">
                  {channel === "nightly"
                    ? t.settings.nightlyBody + (y?.latest.nightly ? t.settings.latest(y.latest.nightly) : "")
                    : t.settings.stableBody + (y?.latest.stable ? t.settings.latest(y.latest.stable) : "")}
                </p>
              </div>
            )}

            <button
              type="button"
              disabled={running || !info || (missing && !info.canInstall)}
              onClick={() => void update(channel)}
              className="flex h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 font-semibold text-accent-ink transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {running ? (
                <ArrowsClockwiseIcon size={20} weight="bold" className="animate-spin" />
              ) : missing ? (
                <DownloadSimpleIcon size={20} weight="bold" />
              ) : (
                <ArrowsClockwiseIcon size={20} weight="bold" />
              )}
              {action}
            </button>

            {missing && info && !info.canInstall && (
              <p className="text-sm text-danger">
                {t.settings.noWinget}
              </p>
            )}

            {job && (job.status === "running" || Date.now() - (job.finishedAt ?? 0) < 5 * 60_000) && (
              <div className="flex flex-col gap-2">
                {job.status !== "running" && (
                  <p className={cn("text-sm font-medium", job.status === "error" ? "text-danger" : "text-accent-text")}>
                    {job.message}
                  </p>
                )}
                <pre
                  ref={logBox}
                  aria-live="polite"
                  className="max-h-36 overflow-y-auto rounded-[10px] bg-bg p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-fg-2 scroll-area"
                >
                  {job.log.length ? job.log.join("\n") : t.settings.starting}
                </pre>
              </div>
            )}
          </div>

          {info && (
            <ul className="divide-y divide-line px-1">
              <Dependency name="Deno" role={t.settings.denoRole} path={info.deno} fix="winget install DenoLand.Deno" />
              <Dependency name="FFmpeg" role={t.settings.ffmpegRole} path={info.ffmpeg} fix="winget install yt-dlp.FFmpeg" />
            </ul>
          )}
        </section>
        )}
      </div>
    </Modal>
  );
}
