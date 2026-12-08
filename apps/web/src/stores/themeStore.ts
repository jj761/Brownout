// Colour theme: dark by default, light on request. public/theme-init.js applies the saved
// choice before the first paint; this store keeps React in step with the <html> class.
import { create } from 'zustand';

export type Theme = 'dark' | 'light';

const KEY = 'brownout:theme';

function current(): Theme {
  return document.documentElement.classList.contains('light') ? 'light' : 'dark';
}

type ThemeState = { theme: Theme; toggle: () => void };

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: current(),
  toggle: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Storage unavailable: the choice lasts until the page reloads.
    }
    set({ theme: next });
  },
}));
