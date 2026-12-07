import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { loadKoma } from './load.mjs';

const k = loadKoma();
const parse = n => ({ ...k('parseName')(n) });

test('parseName finds series and volume in common names', () => {
  const cases = {
    'One Piece T01': ['One Piece', '1'],
    'Berserk - Tome 12': ['Berserk', '12'],
    'Naruto Vol.3': ['Naruto', '3'],
    'Naruto Vol. 3': ['Naruto', '3'],
    'Kingdom Volume 12 - The Title': ['Kingdom', '12'],
    'Bleach v03': ['Bleach', '3'],
    'Spawn #5': ['Spawn', '5'],
    'One Piece Tomo 4': ['One Piece', '4'],
    'Hunter x Hunter n°4': ['Hunter x Hunter', '4'],
    'Saint Seiya T 3': ['Saint Seiya', '3'],
    One_Piece_T01: ['One Piece', '1'],
    '[Team] One Piece T10.5 (2020) [FR]': ['One Piece', '10.5'],
    '20th Century Boys T03 FR': ['20th Century Boys', '3'],
    'Dragon Ball 07': ['Dragon Ball', '7'],
    'Akira - 3': ['Akira', '3'],
  };
  for (const [name, [series, vol]] of Object.entries(cases))
    assert.deepEqual(parse(name), { series, vol }, name);
});

test('parseName leaves names without a volume alone', () => {
  for (const name of ['Mob Psycho 100', 'Attack on Titan', 'Part 2', 'Images'])
    assert.deepEqual(parse(name), { series: '', vol: '' }, name);
  assert.deepEqual(parse('Tome 3'), { series: '', vol: '3' });
});

test('jobMeta: one volume, merged volumes, split parts', () => {
  const jobMeta = (...a) => ({ ...k('jobMeta')(...a) });
  const t1 = { series: 'One Piece', vol: '1', author: 'Eiichiro Oda' },
    t2 = { series: 'one piece', vol: '2', author: '' },
    t3 = { series: 'One Piece', vol: '3' };
  assert.deepEqual(jobMeta([t1], 'One Piece T01'), { series: 'One Piece', vol: '1', author: 'Eiichiro Oda' });
  assert.deepEqual(jobMeta([t2, t3, t1], 'x'), { series: 'one piece', vol: '2', author: 'Eiichiro Oda' });
  assert.deepEqual(jobMeta([t1, { series: 'Naruto', vol: '1' }], 'x'), {
    series: '',
    vol: '',
    author: 'Eiichiro Oda',
  });
  assert.equal(jobMeta([t3], 'x', 0, 2).vol, '3.1');
  assert.equal(jobMeta([t3], 'x', 1, 2).vol, '3.2');
  assert.equal(jobMeta([t3], 'x', 11, 12).vol, '3.12');
  assert.deepEqual(jobMeta([{ series: '', vol: '' }], 'Big Book', 1, 3), {
    series: 'Big Book',
    vol: '2',
    author: '',
  });
  assert.deepEqual(jobMeta([{ series: 'Akira', vol: 'abc' }], 'x'), { series: 'Akira', vol: '', author: '' });
});

const jpg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const pages = n => Array.from({ length: n }, jpg);

test('buildEpub writes series, volume and author for e-readers', async () => {
  Object.assign(k('S'), { brand: 'Kobo', model: 2, dir: 'rtl' });
  const blob = await k('buildEpub')('One Piece T01', pages(3), null, {
    series: 'One Piece & Co',
    vol: '1',
    author: 'Eiichiro Oda',
  });
  const opf = await (
    await JSZip.loadAsync(await blob.arrayBuffer())
  )
    .file('OEBPS/content.opf')
    .async('string');
  assert.match(opf, /<dc:creator id="creator">Eiichiro Oda<\/dc:creator>/);
  assert.match(opf, /<meta refines="#creator" property="role" scheme="marc:relators">aut<\/meta>/);
  assert.match(opf, /<meta property="belongs-to-collection" id="series">One Piece &amp; Co<\/meta>/);
  assert.match(opf, /<meta refines="#series" property="collection-type">series<\/meta>/);
  assert.match(opf, /<meta refines="#series" property="group-position">1<\/meta>/);
  assert.match(opf, /<meta name="calibre:series" content="One Piece &amp; Co"\/>/);
  assert.match(opf, /<meta name="calibre:series_index" content="1"\/>/);
  assert.equal((opf.match(/cover-image/g) || []).length, 1);
  assert.match(opf, /id="i0001" href="Images\/p0001.jpg" media-type="image\/jpeg" properties="cover-image"/);
});

test('buildEpub without information writes no empty series or author', async () => {
  const blob = await k('buildEpub')('Solo', pages(2), null);
  const opf = await (
    await JSZip.loadAsync(await blob.arrayBuffer())
  )
    .file('OEBPS/content.opf')
    .async('string');
  assert.doesNotMatch(opf, /dc:creator|belongs-to-collection|calibre:series/);
  assert.match(opf, /<meta name="cover" content="i0001"\/>/);
});

test('buildEpub uses the chosen page as cover', async () => {
  const blob = await k('buildEpub')('Solo', pages(4), null, { cover: 2 });
  const opf = await (
    await JSZip.loadAsync(await blob.arrayBuffer())
  )
    .file('OEBPS/content.opf')
    .async('string');
  assert.match(opf, /id="i0003" href="Images\/p0003.jpg" media-type="image\/jpeg" properties="cover-image"/);
  assert.equal((opf.match(/cover-image/g) || []).length, 1);
  assert.match(opf, /<meta name="cover" content="i0003"\/>/);
  const out = await k('buildEpub')('Solo', pages(2), null, { cover: 9 });
  const opf2 = await (
    await JSZip.loadAsync(await out.arrayBuffer())
  )
    .file('OEBPS/content.opf')
    .async('string');
  assert.match(opf2, /<meta name="cover" content="i0001"\/>/, 'out-of-range cover falls back to page 1');
});

test('buildCbz writes Series, Number, Writer and the cover page in ComicInfo.xml', async () => {
  Object.assign(k('S'), { dir: 'rtl' });
  const blob = await k('buildCbz')('Berserk T12', pages(5), {
    series: 'Berserk',
    vol: '12',
    author: 'Kentaro Miura',
    cover: 1,
  });
  const ci = await (await JSZip.loadAsync(await blob.arrayBuffer())).file('ComicInfo.xml').async('string');
  assert.match(
    ci,
    /<Title>Berserk T12<\/Title><Series>Berserk<\/Series><Number>12<\/Number><Writer>Kentaro Miura<\/Writer><PageCount>5<\/PageCount><Manga>YesAndRightToLeft<\/Manga><Pages><Page Image="1" Type="FrontCover"\/><\/Pages>/
  );
  const plain = await k('buildCbz')('Solo', pages(2));
  const ci2 = await (await JSZip.loadAsync(await plain.arrayBuffer())).file('ComicInfo.xml').async('string');
  assert.doesNotMatch(ci2, /<Series>|<Number>|<Writer>|<Pages>/);
});
