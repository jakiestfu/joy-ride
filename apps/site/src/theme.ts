import { useEffect, useState } from 'react';

export type DemoTheme = 'light' | 'dark';

function initialTheme(): DemoTheme {
  try {
    const saved = localStorage.getItem('joy-ride-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* Storage may be disabled in an embedded browser. */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useDemoTheme() {
  const [theme, setTheme] = useState<DemoTheme>(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.jrTheme = theme;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        getComputedStyle(document.documentElement).getPropertyValue('--drive-bg').trim(),
      );
    try {
      localStorage.setItem('joy-ride-theme', theme);
    } catch {
      /* Optional. */
    }
  }, [theme]);
  return [theme, () => setTheme((current) => (current === 'light' ? 'dark' : 'light'))] as const;
}
