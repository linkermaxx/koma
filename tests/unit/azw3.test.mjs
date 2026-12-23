import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadKoma } from './load.mjs';
import { readKF8, exthStr, exthNum, jpegSize, palmRecords } from './kf8-reader.mjs';

const kindlegen = new Uint8Array(
  fs.readFileSync(new URL('../fixtures/kindlegen-comic.mobi', import.meta.url))
);
const ref = readKF8(kindlegen);
const jpegs = ref.resources.filter(r => r.kind === 'jpeg').map(r => new Uint8Array(r.data));

test('the test reader understands a real kindlegen comic', () => {
  assert.equal(ref.head.version, 8);
  assert.equal(ref.pages.length, 3);
  ref.pages.forEach((p, i) => {
    assert.match(
      p,
      new RegExp(
        `<body aid="[0-9A-V]+"><div aid="[0-9A-V]+"><img src="kindle:embed:000${i + 1}\\?mime=image/jpg"`
      )
    );
    assert.match(p, /<\/body><\/html>$/);
  });
  assert.deepEqual(
    ref.ncx.map(e => [e.label, e.posfid]),
    [
      ['Page 1', [0, 0]],
      ['Page 2', [1, 0]],
      ['Page 3', [2, 0]],
    ]
  );
  assert.equal(ref.ncx[1].offset, ref.pages[0].length + ref.pages[1].indexOf('<body'));
  assert.match(ref.resc.xml, /<itemref idref="p1" skelid="0"\/>/);
  assert.deepEqual(ref.resc.words, [16, 1, ref.resc.header.length]);
  assert.equal(exthStr(ref, 122), 'true');
  assert.equal(exthStr(ref, 129), 'kindle:embed:0004');
  assert.equal(exthNum(ref, 202), 4);
});

const k = loadKoma(['i18n', 'core', 'azw3', 'book']);
const AZW3 = k('AZW3');
const build = (over = {}) =>
  readKF8(
    AZW3.build({
      title: 'One Piece T01–T02',
      lang: 'fr',
      w: 1264,
      h: 1680,
      rtl: true,
      pages: [0, 1, 2, 0, 1, 2, 0].map(i => jpegs[i]),
      sides: ['center', 'right', 'left', 'right', 'left', 'center', 'right'],
      toc: [
        { t: 'One Piece T01', i: 0 },
        { t: 'One Piece T02 — l’île', i: 4 },
      ],
      thumb: jpegs[3],
      now: new Date('2026-12-08T10:00:00Z'),
      uid: 42,
      ...over,
    })
  );

test('AZW3: PalmDB and MOBI 8 header', () => {
  const b = build();
  assert.equal(b.pdb.type, 'BOOKMOBI');
  assert.equal(b.pdb.name, 'One_Piece_T01_T02');
  assert.deepEqual(b.pdb.ids.slice(0, 3), [0, 2, 4]);
  assert.equal(b.pdb.seed, 2 * b.pdb.recs.length + 1);
  assert.equal(b.head.magic, 'MOBI');
  assert.equal(b.head.version, 8);
  assert.equal(b.head.headerLength, 264);
  assert.equal(b.head.encoding, 65001);
  assert.equal(b.head.bookType, 2);
  assert.equal(b.head.title, 'One Piece T01–T02');
  assert.equal(b.head.language, 12);
  assert.equal(b.text.length, b.head.textLength);
  assert.equal(b.head.recordSize, 4096);
  assert.equal(b.head.fdstCount, 2);
  assert.equal(b.pdb.recs.at(-1).length, 4, 'ends with the EOF record');
  for (const r of b.pdb.recs) assert.ok(r.length < 16 * 1048576);
});

test('AZW3: one fixed-layout page per image, rebuilt from skeletons and fragments', () => {
  const b = build();
  assert.equal(b.pages.length, 7);
  b.pages.forEach((p, i) => {
    assert.match(
      p,
      /^<\?xml version="1.0" encoding="UTF-8"\?><html xmlns="http:\/\/www.w3.org\/1999\/xhtml">/
    );
    assert.match(p, /<meta name="viewport" content="width=1264, height=1680"\/>/);
    assert.match(p, /<link href="kindle:flow:0001\?mime=text\/css"/);
    const src = p.match(/<img src="kindle:embed:([0-9A-V]{4})\?mime=image\/jpg"/);
    assert.ok(src, p);
    assert.equal(parseInt(src[1], 32), i + 1, 'page i shows resource i+1');
    assert.match(
      p,
      /<body aid="[0-9A-V]+"><div style="text-align:center;" aid="[0-9A-V]+">.*<\/div><\/body><\/html>$/
    );
    // Every opened tag is closed (minus the self-closing ones).
    const open = (p.match(/<(div|body|html|head|title)\b/g) || []).length,
      close = (p.match(/<\/(div|body|html|head|title)>/g) || []).length;
    assert.equal(open, close);
  });
  assert.equal(b.frags.length, 7);
  b.frags.forEach((f, i) => {
    assert.equal(f.seq, i);
    assert.equal(f.file, i);
    assert.match(f.selector, /^P-\/\/\*\[@aid='[0-9A-V]+'\]$/);
  });
  assert.match(b.cssFlows[0], /width:1264px;height:1680px/);
});

test('AZW3: images, cover and library thumbnail', () => {
  const b = build();
  const imgs = b.resources.filter(r => r.kind === 'jpeg');
  assert.equal(imgs.length, 8, '7 pages + thumbnail');
  for (const r of imgs) assert.deepEqual([...r.data.subarray(0, 4)], [0xff, 0xd8, 0xff, 0xe0], 'JFIF');
  assert.deepEqual([...b.resources[1].data], [...jpegs[1]]);
  assert.equal(exthNum(b, 201), 0, 'cover is the first page');
  const th = exthNum(b, 202);
  assert.equal(b.resources[th].kind, 'jpeg');
  assert.ok(Math.max(...jpegSize(b.resources[th].data)) <= 800);
  assert.equal(exthStr(b, 129), 'kindle:embed:' + th.toString(32).toUpperCase().padStart(4, '0'));
  assert.equal(exthNum(b, 125), b.resources.length);
});

test('AZW3: chosen cover and author', () => {
  const b = build({ cover: 2, author: 'Oda' });
  assert.equal(exthNum(b, 201), 2);
  assert.match(b.resc.xml, /<meta name="cover" content="i0003"\/>/);
  assert.equal(exthStr(b, 100), 'Oda');
  assert.equal(exthNum(build({ cover: 99 }), 201), 0, 'out of range falls back to the first page');
});

test('AZW3: fixed-layout comic EXTH, as kindlegen writes it from KCC metadata', () => {
  const b = build();
  assert.equal(exthStr(b, 100), 'Koma');
  assert.equal(exthStr(b, 122), 'true');
  assert.equal(exthStr(b, 123), 'comic');
  assert.equal(exthStr(b, 124), 'none');
  assert.equal(exthStr(b, 126), '1264x1680');
  assert.equal(exthStr(b, 127), 'true');
  assert.equal(exthStr(b, 128), 'true');
  assert.equal(exthStr(b, 132), 'false');
  assert.equal(exthStr(b, 524), 'fr');
  assert.equal(exthStr(b, 525), 'horizontal-rl');
  assert.equal(exthStr(b, 527), 'rtl');
  assert.equal(b.exth.get(501), undefined, 'no cdetype: it can hide the back-to-library button');
  assert.equal(b.exth.get(503), undefined, 'no updated title: it breaks fixed-layout navigation');
  const l = build({ rtl: false, lang: 'en' });
  assert.equal(exthStr(l, 527), 'ltr');
  assert.equal(exthStr(l, 525), 'horizontal-lr');
});

test('AZW3: table of contents for merged volumes', () => {
  const b = build();
  assert.deepEqual(
    b.ncx.map(e => [e.label, e.posfid, e.depth]),
    [
      ['One Piece T01', [0, 0], 0],
      ['One Piece T02 — l’île', [4, 0], 0],
    ]
  );
  const start = i => b.pages.slice(0, i).reduce((a, p) => a + p.length, 0) + b.pages[i].indexOf('<body');
  assert.equal(b.ncx[0].offset, start(0));
  assert.equal(b.ncx[1].offset, start(4));
  assert.equal(b.ncx[0].length, start(4) - start(0));
  assert.equal(b.ncx[1].offset + b.ncx[1].length, b.flows[0][1]);
});

test('AZW3: RESC spine carries page sides for landscape pairing', () => {
  const b = build();
  assert.deepEqual(b.resc.words, [16, 1, b.resc.header.length]);
  assert.match(b.resc.header, /^size=[0-9A-V]+&version=1&type=1$/);
  assert.match(b.resc.xml, /<spine toc="ncx" page-progression-direction="rtl">/);
  const props = [...b.resc.xml.matchAll(/skelid="(\d+)" linear="yes"(?: properties="([^"]+)")?/g)].map(m => [
    +m[1],
    m[2],
  ]);
  assert.deepEqual(props, [
    [0, 'rendition:page-spread-center'],
    [1, 'page-spread-right'],
    [2, 'page-spread-left'],
    [3, 'page-spread-right'],
    [4, 'page-spread-left'],
    [5, 'rendition:page-spread-center'],
    [6, 'page-spread-right'],
  ]);
  const web = build({ webtoon: true, rtl: false });
  assert.doesNotMatch(web.resc.xml, /properties=/);
  assert.match(web.resc.xml, /page-progression-direction="ltr"/);
});

test('AZW3: big books roll indexes over several records', () => {
  const pages = Array.from({ length: 3000 }, () => jpegs[2]);
  const b = build({ pages, sides: pages.map(() => 'center'), toc: [{ t: 'x', i: 0 }] });
  assert.equal(b.pages.length, 3000);
  assert.equal(b.frags.length, 3000);
  assert.match(b.pages[2999], /kindle:embed:02TO\?/); // 3000 in base 32
  for (const r of b.pdb.recs)
    if (String.fromCharCode(...r.subarray(0, 4)) === 'INDX') assert.ok(r.length <= 0x10000);
});

test('AZW3: adds the JFIF marker an encoder left out', () => {
  const exif = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4, 0, 0, ...jpegs[0].subarray(2)]);
  const b = build({ pages: [exif], sides: ['center'], thumb: null, toc: [] });
  assert.deepEqual([...b.resources[0].data.subarray(0, 4)], [0xff, 0xd8, 0xff, 0xe0]);
  assert.equal(exthNum(b, 202), undefined);
});

test('buildAzw3 uses the e-reader size, reading direction and double-page sides', async () => {
  const S = k('S');
  Object.assign(S, { brand: 'Kindle', model: 1, dir: 'rtl' });
  const imgs = [0, 1, 2, 0].map(i => new Blob([jpegs[i]]));
  imgs[1].half = 1;
  imgs[2].half = 2;
  const blob = await k('buildAzw3')('Vol', imgs, [{ t: 'Vol', i: 0 }], new Blob([jpegs[3]]));
  const b = readKF8(new Uint8Array(await blob.arrayBuffer()));
  assert.equal(exthStr(b, 126), '1236x1648');
  assert.match(
    b.resc.xml,
    /skelid="1" linear="yes" properties="page-spread-right"\/><itemref idref="p0003" skelid="2" linear="yes" properties="page-spread-left"/
  );
  assert.equal(palmRecords(new Uint8Array(await blob.arrayBuffer())).name, 'Vol');
});

test('Kindle gets AZW3 automatically only in the desktop app', () => {
  const S = k('S');
  Object.assign(S, { brand: 'Kindle', model: 0, fmt: 'auto' });
  assert.equal(k('fmtOf')(), 'epub');
  assert.equal(k('autoMax')(), 200);
  k('window').__TAURI__ = { core: {} };
  assert.equal(k('fmtOf')(), 'azw3');
  assert.equal(k('autoMax')(), 400);
  S.brand = 'Kobo';
  assert.equal(k('fmtOf')(), 'kepub');
  delete k('window').__TAURI__;
});
