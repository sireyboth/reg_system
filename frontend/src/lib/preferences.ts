import { createPersistedStore } from "./persisted-store";

export const THEME_STORAGE_KEY = "reg.theme";
export const SIDEBAR_STORAGE_KEY = "reg.sidebar";

export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export const SIDEBAR_STATES = ["expanded", "collapsed"] as const;
export type SidebarState = (typeof SIDEBAR_STATES)[number];

/** Light unless the person picks Dark or System in Settings (or with the top bar toggle). */
export const DEFAULT_THEME: ResolvedTheme = "light";

export const themeStore = createPersistedStore<ThemePreference>(
  THEME_STORAGE_KEY,
  DEFAULT_THEME,
  THEME_PREFERENCES,
);

export const sidebarStore = createPersistedStore<SidebarState>(
  SIDEBAR_STORAGE_KEY,
  "expanded",
  SIDEBAR_STATES,
);

export const FOLDED_SECTIONS_STORAGE_KEY = "reg.sidebar.folded";
/** <style> the boot script adds to fold saved sections before paint; SidebarNav removes it. */
export const FOLDED_BOOT_STYLE_ID = "sidebar-folded-boot";

/** Sidebar sections the person folded, as comma-separated section ids ("" = all open). */
export const foldedSectionsStore = createPersistedStore<string>(
  FOLDED_SECTIONS_STORAGE_KEY,
  "",
  (raw) => /^[\w,-]*$/.test(raw),
);

/*
 * Folds the saved sections before first paint. Server HTML renders every section open, so without
 * this they would flash open on reload. Scoped to where the sidebar shows labels (expanded desktop,
 * mobile drawer): the icon rail always shows every icon. Ids are checked to [\w-] before use.
 */
const foldedBootSnippet = `var f=localStorage.getItem(${JSON.stringify(FOLDED_SECTIONS_STORAGE_KEY)});if(f&&/^[\\w,-]+$/.test(f)){var m="",w="",p="html:not([data-sidebar=collapsed]) ",ids=f.split(",");for(var i=0;i<ids.length;i++){if(!ids[i])continue;var s='[data-nav-section="'+ids[i]+'"]',a=s+">.nav-section-panel{grid-template-rows:0fr}",b=s+">button .nav-chevron{transform:none}";m+=a+b;w+=p+a+p+b}if(m){var st=document.createElement("style");st.id=${JSON.stringify(
  FOLDED_BOOT_STYLE_ID,
)};st.textContent="@media (min-width:1280px){"+w+"}@media (max-width:767.98px){"+m+"}";document.head.appendChild(st)}}`;

/**
 * Runs synchronously in <head> before first paint (see app/layout.tsx), so the stored theme and
 * sidebar width are applied before any content renders. Must stay dependency-free ES5.
 */
export const preferencesBootScript = `(function(){try{var d=document.documentElement;var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==="system"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}else if(t!=="light"&&t!=="dark"){t=${JSON.stringify(DEFAULT_THEME)}}d.setAttribute("data-theme",t);d.style.colorScheme=t;if(localStorage.getItem(${JSON.stringify(
  SIDEBAR_STORAGE_KEY,
)})==="collapsed"){d.setAttribute("data-sidebar","collapsed")}${foldedBootSnippet}}catch(e){}})();`;

export function applyTheme(theme: ResolvedTheme) {
  const root = document.documentElement;
  if (root.getAttribute("data-theme") === theme) return;
  // Suppress every CSS transition for one frame so the whole UI switches at once
  // instead of each element fading at its own speed.
  root.setAttribute("data-theme-switching", "");
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = theme;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => root.removeAttribute("data-theme-switching"));
  });
}

export function applySidebarState(state: SidebarState) {
  const root = document.documentElement;
  if (state === "collapsed") root.setAttribute("data-sidebar", "collapsed");
  else root.removeAttribute("data-sidebar");
}
