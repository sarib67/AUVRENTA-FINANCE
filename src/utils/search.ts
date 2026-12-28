import { useCallback, useState } from 'react';

export function normalizeSearchQuery(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesForgivingSearch(query: string, fields: Array<string | number | null | undefined>): boolean {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) return true;

  const haystack = normalizeSearchQuery(
    fields
      .filter((v) => v !== null && v !== undefined)
      .map((v) => String(v))
      .join(' ')
  );
  if (!haystack) return false;
  if (haystack.includes(normalizedQuery)) return true;

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  return tokens.every((token) => haystack.includes(token));
}

export function useRecentSearches(storageKey: string, maxItems = 4) {
  const fullKey = `aurelis.recent_search.${storageKey}`;
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(fullKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string').slice(0, maxItems);
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const recordSearch = useCallback(
    (term: string) => {
      const cleaned = term.replace(/\s+/g, ' ').trim();
      if (cleaned.length < 2) return;
      setRecent((prev) => {
        const next = [cleaned, ...prev.filter((item) => item.toLowerCase() !== cleaned.toLowerCase())].slice(0, maxItems);
        try {
          localStorage.setItem(fullKey, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    [fullKey, maxItems]
  );

  const clearRecent = useCallback(() => {
    setRecent([]);
    try {
      localStorage.removeItem(fullKey);
    } catch {
      // Ignore
    }
  }, [fullKey]);

  return { recent, recordSearch, clearRecent };
}
