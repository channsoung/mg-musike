import { contextBridge, ipcRenderer } from "electron";

// The only bridge between the web app and the desktop shell.
contextBridge.exposeInMainWorld("musikeDesktop", {
  platform: process.platform,
  setTheme: (theme: "dark" | "light") => ipcRenderer.send("musike:theme", theme),
  setLanguage: (lang: string) => ipcRenderer.send("musike:lang", lang),
  retry: () => ipcRenderer.send("musike:retry"),
  /** Whether this build can show a Discord status (it has an application id). */
  discordAvailable: ipcRenderer.sendSync("musike:discord-available") === true,
  setDiscord: (now: unknown) => ipcRenderer.send("musike:discord", now),
});
