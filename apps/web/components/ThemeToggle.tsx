'use client';

import { useEffect, useRef, useState } from 'react';

type Theme = 'light' | 'dark';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

function readLocalTheme(): Theme | null {
  try {
    const storedTheme = localStorage.getItem('enis-theme');
    return isTheme(storedTheme) ? storedTheme : null;
  } catch {
    return null;
  }
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const preferenceRevision = useRef(0);

  useEffect(() => {
    let active = true;
    let desktopPreference: Theme | null = null;
    const mediaQuery = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    const initialTheme = document.documentElement.dataset.theme;
    const systemTheme = () => mediaQuery
      ? mediaQuery.matches ? 'dark' : 'light'
      : isTheme(initialTheme) ? initialTheme : 'light';
    const applyTheme = (nextTheme: Theme) => {
      document.documentElement.dataset.theme = nextTheme;
      setTheme(nextTheme);
    };
    const followSystemTheme = () => {
      if (desktopPreference || readLocalTheme()) return;
      applyTheme(systemTheme());
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'enis-theme' && event.key !== null) return;
      preferenceRevision.current += 1;
      const nextTheme = isTheme(event.newValue)
        ? event.newValue
        : desktopPreference ?? systemTheme();
      applyTheme(nextTheme);
    };
    const startingRevision = preferenceRevision.current;
    const initializeTheme = async () => {
      let storedDesktopTheme: Theme | null = null;
      try {
        storedDesktopTheme = await window.enis?.getTheme() ?? null;
      } catch {
        // Browser mode and older desktop builds use localStorage instead.
      }
      if (!active || preferenceRevision.current !== startingRevision) return;
      desktopPreference = isTheme(storedDesktopTheme) ? storedDesktopTheme : null;
      applyTheme(desktopPreference ?? readLocalTheme() ?? systemTheme());
    };

    mediaQuery?.addEventListener('change', followSystemTheme);
    window.addEventListener('storage', handleStorage);
    void initializeTheme();
    return () => {
      active = false;
      mediaQuery?.removeEventListener('change', followSystemTheme);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const chooseTheme = (nextTheme: Theme) => {
    preferenceRevision.current += 1;
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    try {
      localStorage.setItem('enis-theme', nextTheme);
    } catch {
      // Theme changes still apply for the current session.
    }
    void window.enis?.setTheme?.(nextTheme)?.catch((error: unknown) => {
      console.error(`Impossible d’enregistrer le thème : ${String(error)}`);
    });
  };

  return (
    <div className="theme-switch" role="group" aria-label="Thème de l’application">
      <button type="button" aria-pressed={theme === null ? undefined : theme === 'light'} onClick={() => chooseTheme('light')}>Clair</button>
      <button type="button" aria-pressed={theme === null ? undefined : theme === 'dark'} onClick={() => chooseTheme('dark')}>Sombre</button>
    </div>
  );
}