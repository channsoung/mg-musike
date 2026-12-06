import { buzz } from "../stores/look";

/** How long a finger rests on something before it counts as a long press. */
const HOLD_MS = 450;
/** Moving further than this (scrolling, dragging) is not a long press. */
const SLOP = 10;

/**
 * Long press on touch screens = right click: holding a finger on anything with an onContextMenu handler (song rows,
 * video cards, the mini player…) opens its menu, with a short buzz. Android's web view doesn't reliably send its own
 * `contextmenu` for a long press, so this sends one; the tap that ends the press is then swallowed, so the song under
 * the finger doesn't also start playing. Mouse right clicks are left to the browser.
 */
export function installLongPress() {
  let timer = 0;
  let startX = 0;
  let startY = 0;
  /** A long press just opened a menu: the click its release makes is not a tap. */
  let swallow = false;

  const cancel = () => {
    clearTimeout(timer);
    timer = 0;
  };

  window.addEventListener(
    "pointerdown",
    (e) => {
      cancel();
      swallow = false;
      if (e.pointerType === "mouse" || !e.isPrimary || !(e.target instanceof Element)) return;
      const target = e.target;
      startX = e.clientX;
      startY = e.clientY;
      timer = window.setTimeout(() => {
        timer = 0;
        const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: startX, clientY: startY });
        // Only something that handles it (calls preventDefault) has a menu; elsewhere a long press stays a press.
        if (!target.isConnected || target.dispatchEvent(menu)) return;
        swallow = true;
        buzz(15);
      }, HOLD_MS);
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > SLOP) cancel();
    },
    { capture: true, passive: true },
  );
  window.addEventListener("pointerup", cancel, { capture: true, passive: true });
  window.addEventListener("pointercancel", cancel, { capture: true, passive: true });
  // The web view's own long-press menu, when it does send one: it already counts, so don't send a second. Listened to
  // on the way back up, after the page's handlers, to know whether one of them opened a menu.
  window.addEventListener("contextmenu", (e) => {
    if (!e.isTrusted || !timer) return;
    cancel();
    swallow = e.defaultPrevented;
  });
  // Nothing of the app's own took it: no browser menu either (no "Copy", "Save image"…), as in an app. Typing fields
  // keep theirs (paste), and so does a right click on a link, for opening it elsewhere.
  window.addEventListener("contextmenu", (e) => {
    if (!e.isTrusted || e.defaultPrevented || !(e.target instanceof Element)) return;
    if (e.target.closest("input, textarea, [contenteditable]:not([contenteditable='false']), .selectable")) return;
    if ((e as PointerEvent).pointerType === "mouse" && e.target.closest("a[href]")) return;
    e.preventDefault();
  });
  window.addEventListener(
    "click",
    (e) => {
      if (!swallow) return;
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true },
  );
}
