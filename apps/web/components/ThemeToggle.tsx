'use client';

import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

function isTheme(value: string | undefined): value is Theme {
  return value === 'light' || value === 'dark';
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    let savedTheme: string | null = null;
    try {
      savedTheme = localStorage.getItem('enis-theme');
    } catch {
      // The current page theme remains usable when storage is unavailable.
    }
    const rootTheme = document.documentElement.dataset.theme;
    const nextTheme = savedTheme === 'light' || savedTheme === 'dark'
      ? savedTheme
      : isTheme(rootTheme)
        ? rootTheme
        : typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = nextTheme;
    setTheme(nextTheme);
  }, []);

  const chooseTheme = (nextTheme: Theme) => {
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    try {
      localStorage.setItem('enis-theme', nextTheme);
    } catch {
      // Theme changes still apply for the current session.
    }
  };

  return (
    <div className="theme-switch" role="group" aria-label="Thème de l’application">
      <button type="button" aria-pressed={theme === 'light'} onClick={() => chooseTheme('light')}>Clair</button>
      <button type="button" aria-pressed={theme === 'dark'} onClick={() => chooseTheme('dark')}>Sombre</button>
    </div>
  );
}