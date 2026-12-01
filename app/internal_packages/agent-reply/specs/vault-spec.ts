import { upsertUnderHeading, oneLine, DRAFTS_HEADING } from '../lib/vault';

const NOTE = [
  '# 📅 Pondělí',
  '',
  '## ✅ Today',
  '',
  '### 📅 Kalendář',
  '- 10:00 standup',
  '',
  '## 🗒️ Notes',
  '',
  'moje poznámky',
  '',
].join('\n');

describe('vault', function () {
  it('creates the section before the Notes prose', function () {
    const out = upsertUnderHeading(NOTE, DRAFTS_HEADING, 'id-1', '- [ ] draft id-1');
    expect(out.indexOf(DRAFTS_HEADING) < out.indexOf('## 🗒️ Notes')).toBe(true);
    expect(out).toContain('- [ ] draft id-1');
    expect(out).toContain('moje poznámky');
  });

  it('appends to an existing section', function () {
    const once = upsertUnderHeading(NOTE, DRAFTS_HEADING, 'id-1', '- [ ] draft id-1');
    const twice = upsertUnderHeading(once, DRAFTS_HEADING, 'id-2', '- [ ] draft id-2');
    const section = twice.slice(twice.indexOf(DRAFTS_HEADING), twice.indexOf('## 🗒️ Notes'));
    expect(section).toContain('id-1');
    expect(section).toContain('id-2');
    expect(section.indexOf('id-1') < section.indexOf('id-2')).toBe(true);
  });

  it('replaces the line for the same key instead of duplicating it', function () {
    const once = upsertUnderHeading(NOTE, DRAFTS_HEADING, 'id-1', '- [ ] old id-1');
    const again = upsertUnderHeading(once, DRAFTS_HEADING, 'id-1', '- [ ] new id-1');
    expect(again).toContain('new id-1');
    expect(again).not.toContain('old id-1');
  });

  it('only updates an existing line when asked to', function () {
    expect(
      upsertUnderHeading(NOTE, DRAFTS_HEADING, 'nope', '- x nope', { onlyIfPresent: true })
    ).toEqual(NOTE);
    const once = upsertUnderHeading(NOTE, DRAFTS_HEADING, 'id-1', '- a id-1');
    const updated = upsertUnderHeading(once, DRAFTS_HEADING, 'id-1', '- b id-1', {
      onlyIfPresent: true,
    });
    expect(updated).toContain('- b id-1');
    expect(
      upsertUnderHeading(once, DRAFTS_HEADING, 'id-9', '- c id-9', { onlyIfPresent: true })
    ).toEqual(once);
  });

  it('appends at the end of a note without a Notes heading', function () {
    const out = upsertUnderHeading('# Den\n', DRAFTS_HEADING, 'k', '- x k');
    expect(out).toEqual(`# Den\n\n${DRAFTS_HEADING}\n\n- x k\n`);
  });

  it('flattens and trims text to one line', function () {
    expect(oneLine('Ahoj\n\n  jak   se máš')).toEqual('Ahoj jak se máš');
    expect(oneLine('x'.repeat(300), 10)).toEqual(`${'x'.repeat(9)}…`);
  });
});
