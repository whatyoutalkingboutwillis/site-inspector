import { api } from "../lib/browser-api.js";
/** Extension settings, stored in api.storage.local. */
export const DEFAULTS = {
  showFlag: true,          // paint the toolbar icon with the server's country flag
  flagMode: "network",     // "network" (DNS only) | "geo" (server location, needs ipwho.is)
  geoInPanel: false,       // show city / region in the Domain pane (needs ipwho.is)
  openPageRankKey: "",     // optional key for a PageRank-style score
  bigSurface: "window",    // where ⤢ opens it: "window" | "side" | "tab"
  theme: "light",          // "light" | "dark" | "auto" (follow the OS)
};

export async function getSettings() {
  try {
    return await api.storage.local.get(DEFAULTS);
  } catch (e) {
    return { ...DEFAULTS };
  }
}

export async function setSettings(patch) {
  await api.storage.local.set(patch);
}
