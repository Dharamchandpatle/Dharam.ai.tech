import { useCallback, useSyncExternalStore } from 'react';

const KEY = 'jobsetu-recent-searches';
const MAX = 6;

/** Recent keyword searches, kept in this browser only. Nothing is sent to the server. */
let cache: string[] | null = null;
const listeners = new Set<() => void>();

function read(): string[] {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    cache = Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string').slice(0, MAX) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next: string[]) {
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or disabled (private mode). Recent searches are a convenience, so keep working.
  }
  listeners.forEach((l) => l());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useRecentSearches() {
  const recent = useSyncExternalStore(subscribe, read, () => []);
  const add = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    const lower = clean.toLowerCase();
    write([clean, ...read().filter((t) => t.toLowerCase() !== lower)].slice(0, MAX));
  }, []);
  const clear = useCallback(() => write([]), []);
  return { recent, add, clear };
}
