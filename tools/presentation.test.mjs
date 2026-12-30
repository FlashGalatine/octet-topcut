import { topEight } from './top-eight.mjs';
import { client } from './test-kit.mjs';

export async function verifyPresentation({ check, page, dock, push }) {
  const wire = await client();
  try {
    const literal = '<em>sample</em>';
    wire.command('__status', JSON.stringify({ platform: literal, format: literal, phaseName: 'Literal test' }));
    await dock.getByText('Literal test', { exact: false }).first().waitFor();
    check('status displays provider and format as text', await dock.locator('#status').evaluate((el, marker) =>
      !el.querySelector('em') && el.textContent.split(marker).length === 3, literal));
    await push({ type: 'octet:update', generatedAt: '2026-07-22T20:18:00.000Z', format: literal, tournament: { name: 'Preview test' }, standings: [{ name: literal, placement: 1 }] });
    await dock.locator('#preview').filter({ hasText: 'Preview test' }).waitFor();
    check('preview displays format and leader as text', await dock.locator('#preview').evaluate((el, marker) =>
      !el.querySelector('em') && el.textContent.split(marker).length === 3, literal));
  } finally {
    wire.close();
  }

  async function draw(model) {
    return page.evaluate(async detail => {
      window.dispatchEvent(new CustomEvent('octet:update', { detail }));
      await document.fonts.ready;
      const all = sel => [...document.querySelectorAll(sel)];
      const boxes = all('.oc-set').map(n => n.getBoundingClientRect());
      return {
        tags: [...new Set(all('.oc-slot .oc-tag').map(n => n.textContent))].sort().join(','),
        winners: all('.oc-winners .oc-col').length,
        losers: all('.oc-losers .oc-col').length,
        finals: all('.oc-grandfinal .oc-set').length,
        sets: boxes.length,
        visible: all('.oc-slot .oc-tag').every(tag => {
          const rect = tag.getBoundingClientRect();
          const cell = tag.closest('.oc-name').getBoundingClientRect();
          return rect.width > 0 && rect.left >= cell.left - 1 && rect.right <= cell.right + 1 && tag.scrollWidth <= tag.clientWidth + 1;
        }),
        inside: boxes.every((b, i) => b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight &&
          boxes.slice(i + 1).every(r => r.left >= b.right || r.right <= b.left || r.bottom <= b.top || r.top >= b.bottom)),
        last: all('.oc-grandfinal .oc-winner .oc-tag').at(-1)?.textContent,
      };
    }, model);
  }

  const basic = topEight();
  const result = await draw(basic);
  check('eight distinct tags and ten matches', result.sets === 10 && result.tags === 'Aster,Birch,Clover,Dahlia,Elm,Fern,Gale,Hazel');
  check('four losers columns and two winners columns fit without collisions', result.inside && result.losers === 4 && result.winners === 2);
  const reset = await draw(topEight({ reset: true }));
  check('played reset fits and second slot wins', reset.finals === 2 && reset.last === 'Aster' && reset.inside && reset.sets === 11);
  check('a played reset has a separate label', await page.locator('.oc-reset-label').textContent({ timeout: 1200 }) === 'Reset');
  const placeholder = { id: 'unplayed', round: 4, roundText: 'Grand Final Reset', state: 'upcoming', p1: null, p2: null };
  const unused = await draw({ ...basic, sets: [...basic.sets, placeholder] });
  check('completed cut omits unplayed reset', unused.finals === 1 && unused.sets === 10);

  const longer = { ...basic, sets: [
    { ...basic.sets[0], id: 'old-w', round: 1 }, { ...basic.sets[3], id: 'old-l', round: -1 },
    ...basic.sets.map(s => ({ ...s, round: s.round + Math.sign(s.round) })),
  ] };
  const trimmed = await draw(longer);
  check('earlier phase rounds stay outside the top cut', trimmed.sets === 10 && trimmed.tags === result.tags);
  const singles = { ...basic, bracketType: 'SINGLE_ELIMINATION', sets: basic.sets.slice(0, 7).map((set, i) => ({
    ...set, round: i < 4 ? 1 : i < 6 ? 2 : 3, roundText: i < 4 ? 'Quarter-Final' : i < 6 ? 'Semi-Final' : 'Final',
    p2: i === 1 ? null : set.p2,
  })) };
  const single = await draw(singles);
  check('single elimination includes three rounds and a bye', single.winners === 3 && single.sets === 7 && single.tags.includes('TBD') && single.inside);
  for (const showFlags of [true, false]) {
    const names = await draw(topEight({ showFlags, sponsor: 'Unofficial Example Gaming | Long Sponsor' }));
    check('sponsors leave room for every tag with flags ' + showFlags, names.visible && names.tags === result.tags);
  }
  const newer = { ...topEight(), generatedAt: '2030-01-02T00:00:02Z' };
  const older = { ...topEight(), tournament: { name: 'Old tournament' }, generatedAt: '2030-01-02T00:00:01Z' };
  await push(newer);
  await dock.locator('#preview').filter({ hasText: 'Sunday Invitational' }).waitFor();
  await push(older);
  await page.waitForTimeout(100);
  check('old replay cannot replace the scene', (await page.locator('#tourney').textContent()).includes('Sunday Invitational'));
  check('old replay cannot replace the preview', (await dock.locator('#preview').textContent()).includes('Sunday Invitational'));
  const epoch = '2030-01-02T01:00:00Z';
  const clear = { type: 'octet:update', selectedAt: epoch, generatedAt: epoch, tournament: null, standings: [], sets: [], groups: [], format: 'list' };
  await push(clear);
  await page.locator('.oc-empty').waitFor();
  await push({ ...older, selectedAt: '2030-01-01T00:00:00Z', generatedAt: '2030-01-02T02:00:00Z' });
  await page.waitForTimeout(100);
  check('selection change rejects even a restamped previous result', !(await page.locator('#tourney').textContent()));
  await push({ ...newer, selectedAt: epoch, generatedAt: '2030-01-02T01:00:01Z' });
  await page.locator('.oc-bracket').waitFor();
  check('fresh data after a clear remains visible', (await page.locator('#tourney').textContent()).includes('Sunday Invitational'));
}
