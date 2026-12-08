import Fuse from 'fuse.js';
import { describe, expect, it } from 'vitest';
import { makeGuestSearch, normalizeSearch } from '../src/lib/search';
import type { DirectoryGuest } from '../src/lib/client-types';

function guest(id: string, name: string, extras: Partial<DirectoryGuest> = {}): DirectoryGuest {
  return { id, name, aliases: [], phone: '', tableId: 'T-1', partySize: 1, category: 'Friends', vip: false, notes: '', active: true, createdAt: '2026-12-19T12:00:00.000Z', updatedAt: '2026-12-19T12:00:00.000Z',
    table: { id: 'T-1', number: '12', name: 'Garden', capacity: 12, location: 'Terrace', notes: '', active: true }, state: { arrived: 0, firstArrival: null, lastEvent: null }, ...extras };
}
const fixtures = [guest('G-charlotte', 'Charlotte Whitmore', { aliases: ['The Whitmore family', 'Mrs. Charlotte Ellis'], phone: '+256 (774) 546-556', category: 'Bride’s family' }), guest('G-benjamin', 'Benjamin Ashford', { aliases: ['Ben Ashford', 'Dr Benjamin'], phone: '0772-111-222', category: 'Colleagues' }), guest('G-eleonore', 'Éléonore de la Roche', { aliases: ['Ellie Roche'], phone: '***-***-8091', category: 'Groom’s family' }), guest('G-henry', 'Henry Fairfax')];

describe('instant guest search', () => {
  it('normalizes accents, case, whitespace and common punctuation', () => {
    expect(normalizeSearch('  ÉLÉONORE  de-la   ROCHE! ')).toBe('eleonore de la roche');
    expect(normalizeSearch('Mrs. Charlotte—Whitmore')).toBe('mrs charlotte whitmore');
    expect(normalizeSearch('O’Connor')).toBe('o connor');
  });
  it('finds partial first names, surnames and official names', () => {
    const search = makeGuestSearch(fixtures);
    for (const query of ['charl', 'whitmore', 'Charlotte Whitmore']) expect(search(query)[0]?.id).toBe('G-charlotte');
    expect(search('eleonore')[0]?.id).toBe('G-eleonore');
  });
  it('finds family aliases, alternative names, titles and invitation categories', () => {
    const search = makeGuestSearch(fixtures);
    for (const query of ['Whitmore family', 'Charlotte Ellis']) expect(search(query)[0]?.id).toBe('G-charlotte');
    for (const query of ['Ben Ashford', 'Dr Benjamin', 'colleagues']) expect(search(query)[0]?.id).toBe('G-benjamin');
    expect(search('Ellie Roche')[0]?.id).toBe('G-eleonore');
  });
  it('matches fuzzy spelling and normalized phone formatting', () => {
    const search = makeGuestSearch(fixtures);
    expect(search('Charlot Whitmor')[0]?.id).toBe('G-charlotte'); expect(search('Benjmin Ashfrd')[0]?.id).toBe('G-benjamin');
    expect(search('774 546-556')[0]?.id).toBe('G-charlotte'); expect(search('(0772) 111222')[0]?.id).toBe('G-benjamin'); expect(search('8091')[0]?.id).toBe('G-eleonore');
  });
  it('returns no irrelevant results and treats blank input as the directory', () => {
    const search = makeGuestSearch(fixtures); expect(search('zzzznonexistent')).toEqual([]); expect(search('   ')).toEqual(fixtures); expect(search('7740000')).toEqual([]);
  });
  it('preserves weighted fuzzy ranking for edited names, aliases, and long queries', () => {
    const guests = [...fixtures, guest('G-charlton', 'Charlton Whitmore'), guest('G-alexandria', 'Alexandria Catherine Francesca Montgomery Sinclair')];
    const reference = new Fuse(guests.map(guest => ({
      guest,
      name: normalizeSearch(guest.name),
      keywords: normalizeSearch([...guest.aliases, guest.category].join(' ')),
    })), {
      keys: [{ name: 'name', weight: 0.7 }, { name: 'keywords', weight: 0.3 }],
      threshold: 0.36, ignoreLocation: true, minMatchCharLength: 2,
    });
    const search = makeGuestSearch(guests);
    for (const query of ['Charlote Whitmor', 'Whitmoore family', 'Benjmin Ashfrd', 'Ellie Rooche', 'Alexandria Catherine Francesca Montgomery xxxxxxxxxxxx']) {
      const expected = reference.search(normalizeSearch(query)).map(match => match.item.guest.id);
      expect(expected.length).toBeGreaterThan(0);
      expect(search(query).map(guest => guest.id)).toEqual(expected);
    }
  });
  it('processes a 5,000-invitation directory within the 100 ms search target', () => {
    const guests = Array.from({ length: 5000 }, (_, index) => guest(`G-${index}`, `${['Charlotte', 'Benjamin', 'Eleanor', 'Alexander', 'Florence'][index % 5]} ${['Whitmore', 'Ashford', 'Bennett', 'Fairfax', 'Sinclair'][Math.floor(index / 5) % 5]} ${index}`, { aliases: [`Family ${index}`, `Dr Guest ${index}`], phone: `077${String(index).padStart(7, '0')}` }));
    const search = makeGuestSearch(guests); search('Whitmore');
    const durations = ['Charlot Whitmor', 'Benjmin Ashfrd', 'Florenc Sinclar', 'Eleanr Bennet', 'Alexandr Fairfx'].map(query => { const started = performance.now(); expect(search(query).length).toBeGreaterThan(0); return performance.now() - started; }).sort((a, b) => a - b);
    expect(durations[2]).toBeLessThan(100);
    console.info(`Local fuzzy search, 5,000 invitations: median ${durations[2].toFixed(1)} ms; slowest ${durations[4].toFixed(1)} ms.`);
  });
});
