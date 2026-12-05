/**
 * Links handed to the app from outside: shared to it from another app, or opened with it (the Android app, see
 * native/android.ts). The app may not be on screen yet when the first one arrives, so it waits here until App takes it.
 */

type Listener = (link: string) => void;

let pending: string | null = null;
let listener: Listener | null = null;

export function receiveLink(link: string) {
  if (listener) listener(link);
  else pending = link;
}

/** App's handler; gets a link that arrived before it was ready right away. Returns the unsubscribe. */
export function onSharedLink(handler: Listener): () => void {
  listener = handler;
  if (pending) {
    const link = pending;
    pending = null;
    handler(link);
  }
  return () => {
    if (listener === handler) listener = null;
  };
}
