import { useSyncExternalStore } from "react";

// One MediaQueryList and one subscribe function per query, shared by every user: a component that re-renders
// doesn't unsubscribe and subscribe again, and matchMedia isn't called on each render.
const queries = new Map<string, { subscribe: (onChange: () => void) => () => void; read: () => boolean }>();

function queryFor(query: string) {
  let q = queries.get(query);
  if (!q) {
    const mql = window.matchMedia(query);
    q = {
      subscribe: (onChange) => {
        mql.addEventListener("change", onChange);
        return () => mql.removeEventListener("change", onChange);
      },
      read: () => mql.matches,
    };
    queries.set(query, q);
  }
  return q;
}

export function useMediaQuery(query: string): boolean {
  const q = queryFor(query);
  return useSyncExternalStore(q.subscribe, q.read);
}

export const MD = "(min-width: 768px)";
export const XL = "(min-width: 1280px)";
