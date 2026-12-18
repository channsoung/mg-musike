import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { desktop } from "./lib/desktop";
import { installLongPress } from "./lib/longPress";
import "./styles.css";
import "./tv/tv.css";
import { installTvMode } from "./tv/tvMode";

// The desktop app ships its files locally; a service worker would only risk serving an old version after updates.
if (!desktop) registerSW({ immediate: true });

// Android TV: spatial D-pad navigation + 10-foot styling (no-op elsewhere).
installTvMode();

// Phones and tablets: hold a song (or the player) for its menu, as a right click does with a mouse.
installLongPress();

// Every loop of every endless CSS animation (loading placeholders, the equalizer bars) fires an "animationiteration"
// event that React's root listener walks the tree for. Nothing here listens to it, and on a slow phone those walks
// added up, so it's stopped before it reaches the page.
window.addEventListener("animationiteration", (e) => e.stopPropagation(), true);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
