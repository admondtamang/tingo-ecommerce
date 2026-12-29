export const themes = ["light", "dark", "vineyard"] as const;
export type Theme = (typeof themes)[number];
export const THEME_KEY = "theme";

/** Runs before the first paint: the saved theme, or the system's light or dark. Another tab's choice arrives as a storage event. */
export const themeScript = `(function(){function set(){var t;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}if(${JSON.stringify(themes)}.indexOf(t)<0)t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}set();addEventListener("storage",function(e){if(!e.key||e.key==="${THEME_KEY}")set()})})()`;
