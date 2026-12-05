import { useT } from "../i18n";
import { EXPLICIT_MARK } from "../stores/explicit";

/** The small "E" YouTube Music shows next to songs with strong language. */
export function ExplicitBadge() {
  const t = useT();
  return (
    <span
      title={t.explicit.label}
      aria-label={t.explicit.label}
      className="grid size-[15px] shrink-0 place-items-center rounded-[3px] bg-fg-3/30 text-[9px] leading-none font-bold text-fg-2"
    >
      {EXPLICIT_MARK}
    </span>
  );
}
