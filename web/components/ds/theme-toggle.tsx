"use client";

import { useId, useSyncExternalStore } from "react";
import { cx } from "./cx";
import { Colorfilter, Moon, Sun1 } from "./icons";
import { THEME_KEY, themes, type Theme } from "./theme";
import { Tooltip } from "./tooltip";

const looks = { light: { label: "Light", icon: Sun1 }, dark: { label: "Dark", icon: Moon }, vineyard: { label: "Vineyard", icon: Colorfilter } } as const;

/** The theme lives on <html>: themeScript sets it there before React starts, and when another tab changes it. */
function subscribe(changed: () => void) {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => watch.disconnect();
}

function choose(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage is blocked: the choice lasts until the page is loaded again.
  }
}

/** Light, Dark or Vineyard. Once per screen, in the user menu or the account page. `compact` shows only the icons. */
export function ThemeToggle({ compact }: { compact?: boolean }) {
  const name = useId();
  // The server doesn't know the theme, so nothing is selected until the page runs.
  const current = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme, () => undefined);
  return (
    <fieldset className="inline-flex gap-0.5 self-start rounded-full border border-control bg-surface-muted p-0.5 font-sans">
      <legend className="sr-only">Theme</legend>
      {themes.map((theme) => {
        const { label, icon: I } = looks[theme];
        return (
          <Tooltip key={theme} content={label} disabled={!compact}>
            <label
              className={cx(
                "relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-body-1 whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none",
                "has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus-ring",
                theme === current ? "border-focus bg-surface-raised font-semibold text-heading" : "border-transparent text-body hover:bg-tint-hover",
              )}
            >
              <input type="radio" name={name} value={theme} checked={theme === current} onChange={() => choose(theme)} className="absolute inset-0 m-0 cursor-pointer opacity-0" />
              <I className="size-4 shrink-0" aria-hidden="true" />
              <span className={compact ? "sr-only" : undefined}>{label}</span>
            </label>
          </Tooltip>
        );
      })}
    </fieldset>
  );
}
