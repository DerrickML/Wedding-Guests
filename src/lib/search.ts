import Fuse from 'fuse.js';
import type { DirectoryGuest } from './client-types';

export function normalizeSearch(text: string) {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Each disjoint piece of the query absent from this field costs at least one edit.
function withinEditBudget(field: string, query: string, maxEdits: number) {
  let start = 0;
  let edits = 0;
  for (let end = 1; end <= query.length; end++) {
    if (field.includes(query.slice(start, end))) continue;
    edits++;
    if (edits > maxEdits) return false;
    start = end;
  }
  return true;
}

export function makeGuestSearch(guests: DirectoryGuest[]) {
  const entries = guests.map(guest => ({ guest, name: normalizeSearch(guest.name), keywords: normalizeSearch([...guest.aliases, guest.category].join(' ')), phone: (guest.phone ?? '').replace(/\D/g, '') }));
  const options = {
    keys: [{ name: 'name', weight: 0.7 }, { name: 'keywords', weight: 0.3 }],
    threshold: 0.36, ignoreLocation: true, minMatchCharLength: 2,
  };
  const index = new Fuse(entries, options);
  return (query: string) => {
    const normalized = normalizeSearch(query);
    if (!normalized) return guests;
    const digits = query.replace(/\D/g, '');
    if (digits.length >= 3 && !/[\p{L}]/u.test(query)) return entries.filter(entry => entry.phone.includes(digits)).map(entry => entry.guest);
    // Fuse scores longer patterns in separate 32-character chunks.
    if (normalized.length < 4 || normalized.length > 32) {
      return index.search(normalized).map(result => result.item.guest);
    }
    const maxEdits = Math.floor(normalized.length * options.threshold);
    const candidates = entries.filter(entry =>
      withinEditBudget(entry.name, normalized, maxEdits) || withinEditBudget(entry.keywords, normalized, maxEdits));
    const searchIndex = candidates.length === entries.length ? index : new Fuse(candidates, options);
    return searchIndex.search(normalized).map(result => result.item.guest);
  };
}
