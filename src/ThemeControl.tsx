import { useLayoutEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark' | 'system';
const options = [
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
  { value: 'system', label: 'System theme', Icon: Monitor },
] as const;

function readTheme(): Theme {
  try {
    const stored = localStorage.getItem('workbench-theme');
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch { return 'system'; }
}

export default function ThemeControl() {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useLayoutEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? preference.matches ? 'dark' : 'light' : theme;
      document.documentElement.dataset.theme = resolved;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'dark' ? '#18191b' : '#f7f8fa');
    };
    apply();
    preference.addEventListener('change', apply);
    return () => preference.removeEventListener('change', apply);
  }, [theme]);

  function choose(value: Theme) {
    setTheme(value);
    try { localStorage.setItem('workbench-theme', value); } catch { return; }
  }

  return <div className="theme-control" role="group" aria-label="Appearance">
    {options.map(({ value, label, Icon }) => <button key={value} className="icon-button" title={label} aria-pressed={theme === value} onClick={() => choose(value)}><Icon size={15} /></button>)}
  </div>;
}