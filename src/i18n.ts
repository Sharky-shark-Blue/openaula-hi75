// Minimal bilingual helper: every UI string carries both languages at its call site.
//   t('中文', 'English')
// Language is stored in localStorage and toggled with setLang(); components re-render via useLang().
import { useSyncExternalStore } from 'react';

export type Lang = 'zh' | 'en';
const KEY = 'openaula.lang';

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {}
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

let current: Lang = initial();
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang) {
  if (lang === current) return;
  current = lang;
  try { localStorage.setItem(KEY, lang); } catch {}
  if (typeof document !== 'undefined') document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  listeners.forEach((l) => l());
}

export function toggleLang() {
  setLang(current === 'zh' ? 'en' : 'zh');
}

/** Pick the string for the current language. Works outside React too (alerts, confirms). */
export function t(zh: string, en: string): string {
  return current === 'zh' ? zh : en;
}

/** Subscribe a component to language changes; returns the current language. */
export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => current,
    () => current,
  );
}
