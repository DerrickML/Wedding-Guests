import Fuse from 'fuse.js';
import type { DirectoryGuest } from './client-types';

export function normalizeSearch(text: string) {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
export function makeGuestSearch(guests: DirectoryGuest[]) {
  const entries = guests.map(guest => ({ guest, name: normalizeSearch(guest.name), keywords: normalizeSearch([...guest.aliases, guest.category].join(' ')), phone: (guest.phone ?? '').replace(/\D/g, '') }));
  const index = new Fuse(entries, {
    // Phone lookups use the exact digit path below; avoid fuzzy-scanning every phone.
    // One normalized alias/category field keeps a 5,000-guest search inexpensive.
    keys: [{ name: 'name', weight: 0.7 }, { name: 'keywords', weight: 0.3 }],
    threshold: 0.36, ignoreLocation: true, minMatchCharLength: 2, includeScore: true,
  });
  return (query: string) => {
    const normalized = normalizeSearch(query);
    if (!normalized) return guests;
    const digits = query.replace(/\D/g, '');
    if (digits.length >= 3 && !/[\p{L}]/u.test(query)) return entries.filter(entry => entry.phone.includes(digits)).map(entry => entry.guest);
    return index.search(normalized).map(result => result.item.guest);
  };
}
