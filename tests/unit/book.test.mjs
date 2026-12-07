import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { loadKoma } from './load.mjs';

const k = loadKoma();
const MB = 1048576;
const fakePages = (n, mb) =>
  Array.from({ length: n }, (_, i) => ({ size: Math.round(mb * MB * (0.6 + ((i * 37) % 80) / 100)) }));
const sum = g => g.reduce((a, b) => a + b.size, 0);

test('splitBySize keeps a small book whole', () => {
  const g = k('splitBySize')(fakePages(150, 1), 200 * MB);
  assert.equal(g.length, 1);
});

test('splitBySize cuts a 1.3 GB book into equal parts under 500 MB, losing no page', () => {
  const pages = fakePages(1300, 1);
  const g = k('splitBySize')(pages, 500 * MB);
  assert.equal(g.length, 3);
  assert.equal(g.flat().length, pages.length);
  for (const part of g) assert.ok(sum(part) <= 500 * MB, `part of ${sum(part) / MB} MB`);
  const sizes = g.map(sum);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) < 20 * MB, 'parts are balanced');
});

test('splitBySize with no limit never splits', () => {
  assert.equal(k('splitBySize')(fakePages(600, 1), 0).length, 1);
});

test('autoTitle names merged volumes', () => {
  const autoTitle = k('autoTitle');
  assert.equal(autoTitle(['One Piece T01', 'One Piece T03']), 'One Piece T01–T03');
  assert.equal(autoTitle(['Berserk - Tome 1', 'Berserk - Tome 2']), 'Berserk - Tome 1–2');
  assert.equal(autoTitle(['Solo']), 'Solo');
  assert.equal(autoTitle([]), 'manga');
});

async function epub(pages, opts = {}) {
  const S = k('S');
  Object.assign(S, { brand: 'Kobo', model: 2, dir: 'rtl' }, opts);
  const blob = await k('buildEpub')('Test & <Vol>', pages, [
    { t: 'Tome 1', i: 0 },
    { t: 'Tome 2', i: 3 },
  ]);
  return JSZip.loadAsync(await blob.arrayBuffer());
}
// Node's JSZip takes byte arrays (the browser passes Blobs); the half/center tags ride along the same way.
const jpg = extra => Object.assign(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), extra);

test('buildEpub writes a valid fixed-layout manga EPUB', async () => {
  const z = await epub([jpg(), jpg(), jpg(), jpg()]);
  const names = Object.keys(z.files);
  assert.equal(names[0], 'mimetype', 'mimetype must be the first entry');
  assert.equal(await z.file('mimetype').async('string'), 'application/epub+zip');
  const opf = await z.file('OEBPS/content.opf').async('string');
  assert.match(opf, /rendition:layout">pre-paginated/);
  assert.match(opf, /page-progression-direction="rtl"/);
  assert.match(opf, /original-resolution" content="1264x1680"/);
  assert.match(opf, /<dc:title>Test &amp; &lt;Vol&gt;<\/dc:title>/, 'title is XML-escaped');
  const nav = await z.file('OEBPS/nav.xhtml').async('string');
  assert.match(nav, /p0001\.xhtml">Tome 1/);
  assert.match(nav, /p0004\.xhtml">Tome 2/);
  assert.equal(names.filter(n => n.endsWith('.jpg')).length, 4);
});

test('buildEpub pins the two halves of a double page to one landscape spread', async () => {
  // cover, page, page, half 1, half 2, page
  const z = await epub([jpg(), jpg(), jpg(), jpg({ half: 1 }), jpg({ half: 2 }), jpg()]);
  const opf = await z.file('OEBPS/content.opf').async('string');
  const sides = [...opf.matchAll(/<itemref idref="p(\d+)" properties="([^"]+)"/g)].map(m => m[2]);
  assert.equal(sides[0], 'rendition:page-spread-center');
  assert.equal(sides[3], 'page-spread-right', 'manga: first half on the right');
  assert.equal(sides[4], 'page-spread-left', 'second half on the left');
});

test('buildEpub reads left to right for comics', async () => {
  const z = await epub([jpg(), jpg({ half: 1 }), jpg({ half: 2 })], { dir: 'ltr' });
  const opf = await z.file('OEBPS/content.opf').async('string');
  assert.doesNotMatch(opf, /page-progression-direction/);
  const sides = [...opf.matchAll(/properties="(page-spread-[a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(sides, ['page-spread-left', 'page-spread-right']);
});
