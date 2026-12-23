/*
 * Koma — AZW3 (KF8) writer, so Kindles can open books copied over USB. Pure JavaScript, no kindlegen.
 * One fixed-layout page per image, the way kindlegen lays out a comic. The structure was checked against
 * a kindlegen-built comic and Calibre's KF8 writer: PalmDB, MOBI header + EXTH, text records holding
 * skeleton/fragment XHTML, chunk/skeleton/NCX indexes, image records, a RESC record carrying the spine
 * (page sides for landscape pairing), FDST, FLIS, FCIS, EOF. No DOM access: unit-tested in tests/.
 */

const AZW3 = (() => {
  const enc = new TextEncoder(),
    NULL = 0xffffffff,
    REC = 4096;
  const bytes = s => (typeof s === 'string' ? enc.encode(s) : s);
  const cat = parts => {
    let n = 0;
    for (const p of parts) n += p.length;
    const o = new Uint8Array(n);
    let k = 0;
    for (const p of parts) {
      o.set(p, k);
      k += p.length;
    }
    return o;
  };
  const num =
    size =>
    (...v) => {
      const o = new Uint8Array(size * v.length),
        d = new DataView(o.buffer);
      v.forEach((x, i) => (size === 4 ? d.setUint32(4 * i, x >>> 0) : d.setUint16(2 * i, x)));
      return o;
    };
  const u32 = num(4),
    u16 = num(2),
    zeros = n => new Uint8Array(n),
    align = a => (a.length % 4 ? cat([a, zeros(4 - (a.length % 4))]) : a);
  /* Base 32 with digits 0-9A-V, as in kindle:embed:0001 and aid="UGI0". */
  const b32 = (n, w = 0) => n.toString(32).toUpperCase().padStart(w, '0');
  /* Variable-width integer: 7 bits per byte, high bit set on the last byte. */
  const vwi = v => {
    const b = [];
    do {
      b.push(v & 127);
      v = Math.floor(v / 128);
    } while (v);
    b[0] |= 128;
    return Uint8Array.from(b.reverse());
  };

  /* CNCX: the strings an index points to, as <vwi length><utf-8>. Offsets jump by 0x10000 per record. */
  function cncx(strings) {
    const map = new Map(),
      recs = [];
    let parts = [],
      size = 0;
    for (const s of strings) {
      if (map.has(s)) continue;
      const u = bytes(s.slice(0, 500)),
        raw = cat([vwi(u.length), u]);
      if (size + raw.length > 0x10000 - 1024) {
        recs.push(align(cat(parts)));
        parts = [];
        size = 0;
      }
      map.set(s, recs.length * 0x10000 + size);
      parts.push(raw);
      size += raw.length;
    }
    if (parts.length) recs.push(align(cat(parts)));
    return { map, recs };
  }

  /* An INDX index: a header record (TAGX + geometry), then entry records of under 64 KB each.
     tags: [name, tag number, values per entry, bitmask]; entries: { name, vals: { tag name: [numbers] } }. */
  function index(tags, entries, ncncx) {
    const shift = m => Math.log2(m & -m);
    const tagx = cat([
      bytes('TAGX'),
      u32(12 + 4 * (tags.length + 1), 1),
      Uint8Array.from(tags.flatMap(t => [t[1], t[2], t[3], 0]).concat([0, 0, 0, 1])),
    ]);
    const LIMIT = 0x10000 - 192 - 1048,
      recs = [];
    let cur = null;
    for (const e of entries) {
      let cb = 0;
      const vals = [];
      for (const [nm, , per, mask] of tags) {
        const v = e.vals[nm];
        if (!v) continue;
        cb |= mask & ((v.length / per) << shift(mask));
        for (const x of v) vals.push(vwi(x));
      }
      const name = bytes(e.name),
        raw = cat([Uint8Array.of(name.length), name, Uint8Array.of(cb), ...vals]);
      if (!cur || cur.size + 2 * cur.offs.length + raw.length + 2 > LIMIT) {
        cur = { parts: [], offs: [], size: 0, last: null };
        recs.push(cur);
      }
      cur.offs.push(192 + cur.size);
      cur.parts.push(raw);
      cur.size += raw.length;
      cur.last = name;
    }
    const out = recs.map(r => {
      const block = align(cat(r.parts)),
        idxt = align(cat([bytes('IDXT'), u16(...r.offs)]));
      return cat([
        bytes('INDX'),
        u32(192, 0, 1, 0, 192 + block.length, r.offs.length),
        new Uint8Array(8).fill(255),
        zeros(156),
        block,
        idxt,
      ]);
    });
    const geo = [],
      geoOffs = [];
    let pos = 192 + tagx.length;
    for (const r of recs) {
      geoOffs.push(pos);
      const g = cat([Uint8Array.of(r.last.length), r.last, u16(r.offs.length)]);
      geo.push(g);
      pos += g.length;
    }
    const geometry = align(cat(geo)),
      idxt = align(cat([bytes('IDXT'), u16(...geoOffs)]));
    const head = cat([
      bytes('INDX'),
      u32(192),
      zeros(8),
      u32(2, 192 + tagx.length + geometry.length, recs.length, 65001, NULL, entries.length, 0, 0, 0, ncncx),
      zeros(124),
      u32(192),
      zeros(8),
      tagx,
      geometry,
      idxt,
    ]);
    return [head, ...out];
  }

  /* Kindles want JFIF JPEGs: add the APP0 marker when an encoder left it out. */
  function jfif(img) {
    if (img[0] !== 0xff || img[1] !== 0xd8 || (img[2] === 0xff && img[3] === 0xe0)) return img;
    const app0 = Uint8Array.of(0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0);
    return cat([img.subarray(0, 2), app0, img.subarray(2)]);
  }

  const LANG = { en: 9, fr: 12, es: 10, de: 7, it: 16, ja: 17, nl: 19, pt: 22, ko: 18, zh: 4 };

  function exth(recs) {
    const body = cat(
      recs.map(([type, v]) => {
        const d = typeof v === 'number' ? u32(v) : bytes(v);
        return cat([u32(type, d.length + 8), d]);
      })
    );
    const len = 12 + body.length,
      pad = 4 - (len % 4); // always at least one byte, as kindlegen does
    return cat([bytes('EXTH'), u32(len + pad, recs.length), body, zeros(pad)]);
  }

  /*
   * opts: { title, author, lang, w, h, rtl, webtoon, pages: [Uint8Array JPEG], sides: ['left'|'right'|'center'],
   *         toc: [{ t: label, i: page index }], cover: page index, thumb: Uint8Array JPEG (≤ 330×470), now: Date }
   * Returns the .azw3 file as a Uint8Array.
   */
  function build(o) {
    const W = o.w,
      H = o.h,
      n = o.pages.length,
      now = o.now || new Date(),
      lang = (o.lang || 'en').slice(0, 2);
    if (!n) throw new Error('no pages');

    /* Text: for every page a skeleton (the XHTML shell) followed by its one fragment (the image),
       which the reader inserts just after <body>. aids follow kindlegen: page i counts from i × 1,000,000. */
    const css = `@page{margin:0}html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:#fff}div{margin:0;padding:0}img{display:block;width:${W}px;height:${H}px;margin:0}`;
    const skels = [],
      chunks = [],
      ncxPos = [],
      flow = [];
    let pos = 0;
    for (let i = 0; i < n; i++) {
      const aid = k => b32(i * 1e6 + k);
      const skel = `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${i + 1}</title><meta name="viewport" content="width=${W}, height=${H}"/><link href="kindle:flow:0001?mime=text/css" rel="stylesheet" type="text/css"/></head><body aid="${aid(0)}"></body></html>`;
      // The hidden div is KCC's fix for Kindle's virtual panel mode.
      const frag = `<div style="text-align:center;" aid="${aid(1)}"><div style="display:none;" aid="${aid(2)}">.</div><img src="kindle:embed:${b32(i + 1, 4)}?mime=image/jpg" alt="" width="${W}" height="${H}"/></div>`;
      const ins = skel.indexOf('</body>');
      skels.push({
        name: `SKEL${String(i).padStart(10, '0')}`,
        vals: { count: [1, 1], geo: [pos, skel.length, pos, skel.length] },
      });
      chunks.push({ ins: pos + ins, sel: `P-//*[@aid='${aid(0)}']`, len: frag.length });
      ncxPos.push(pos + skel.indexOf('<body'));
      flow.push(skel, frag);
      pos += skel.length + frag.length;
    }
    const html = flow.join(''),
      text = bytes(html + css);
    if (text.length !== html.length + css.length) throw new Error('page markup must stay ASCII');

    const records = [null];
    let textSize = 0;
    for (let k = 0; k < text.length; k += REC) {
      // Trailing byte 0: no multibyte overlap (the text is ASCII).
      const r = cat([text.subarray(k, k + REC), Uint8Array.of(0)]);
      records.push(r);
      textSize += r.length;
    }
    const lastText = records.length - 1;
    if (textSize % 4) records.push(zeros(textSize % 4));
    const firstNonText = records.length;

    const cx = cncx(chunks.map(c => c.sel));
    const chunkIdx = records.length;
    records.push(
      ...index(
        [
          ['cncx', 2, 1, 1],
          ['file', 3, 1, 2],
          ['seq', 4, 1, 4],
          ['geo', 6, 2, 8],
        ],
        chunks.map((c, i) => ({
          name: String(c.ins).padStart(10, '0'),
          vals: { cncx: [cx.map.get(c.sel)], file: [i], seq: [i], geo: [0, c.len] },
        })),
        cx.recs.length
      ),
      ...cx.recs
    );
    const skelIdx = records.length;
    records.push(
      ...index(
        [
          ['count', 1, 1, 3],
          ['geo', 6, 2, 12],
        ],
        skels,
        0
      )
    );

    /* Table of contents (NCX index), flat, sorted by position like the Kindle needs. */
    const toc = (o.toc && o.toc.length ? o.toc : [{ t: o.title, i: 0 }])
      .filter(e => e.i >= 0 && e.i < n)
      .sort((a, b) => a.i - b.i);
    const tx = cncx(toc.map(e => e.t || o.title)),
      w = Math.max(2, (toc.length - 1).toString(16).length);
    const ncxIdx = records.length;
    records.push(
      ...index(
        [
          ['offset', 1, 1, 1],
          ['length', 2, 1, 2],
          ['label', 3, 1, 4],
          ['depth', 4, 1, 8],
          ['posfid', 6, 2, 16],
        ],
        toc.map((e, k) => {
          const start = ncxPos[e.i],
            end = k + 1 < toc.length ? ncxPos[toc[k + 1].i] : html.length;
          return {
            name: k.toString(16).toUpperCase().padStart(w, '0'),
            vals: {
              offset: [start],
              length: [end - start],
              label: [tx.map.get(e.t || o.title)],
              depth: [0],
              posfid: [e.i, 0],
            },
          };
        }),
        tx.recs.length
      ),
      ...tx.recs
    );

    /* Resources: the pages (o.cover picks the cover, page 1 by default), the RESC spine, then the library thumbnail. */
    const firstRes = records.length,
      cov = o.cover > 0 && o.cover < n ? o.cover : 0;
    o.pages.forEach(p => records.push(jfif(p)));
    const ppd = o.webtoon ? 'ltr' : o.rtl ? 'rtl' : 'ltr';
    const spine = o.pages
      .map((p, i) => {
        const s = !o.webtoon && o.sides && o.sides[i];
        const prop = !s ? '' : s === 'center' ? 'rendition:page-spread-center' : 'page-spread-' + s;
        return `<itemref idref="p${String(i + 1).padStart(4, '0')}" skelid="${i}" linear="yes"${prop ? ` properties="${prop}"` : ''}/>`;
      })
      .join('');
    const resc = `<?xml version="1.0" encoding="UTF-8"?><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf" xmlns="http://www.idpf.org/2007/opf"><meta name="cover" content="i${String(cov + 1).padStart(4, '0')}"/></metadata><spine toc="ncx" page-progression-direction="${ppd}">${spine}</spine>`;
    const rescHead = `size=${b32(resc.length)}&version=1&type=1`,
      rescBody = cat([bytes(rescHead + resc), zeros(1)]);
    records.push(
      cat([bytes('RESC'), u32(16, 1, rescHead.length), rescBody, zeros(REC - (rescBody.length % REC))])
    );
    let thumbOff = null;
    if (o.thumb && o.thumb.length) {
      records.push(jfif(o.thumb));
      thumbOff = records.length - 1 - firstRes;
    }
    const nRes = records.length - firstRes;

    /* FDST: where each flow (0 = XHTML, 1 = CSS) starts and ends in the text. */
    const fdstIdx = records.length;
    records.push(cat([bytes('FDST'), u32(12, 2, 0, html.length, html.length, text.length)]));
    const flisIdx = records.length;
    records.push(cat([bytes('FLIS'), u32(8), u16(65, 0), u32(0, NULL), u16(1, 3), u32(3, 1, NULL)]));
    const fcisIdx = records.length;
    records.push(cat([bytes('FCIS'), u32(20, 16, 2, 0, text.length, 0, 40, 0, 40, 8), u16(1, 1), u32(0)]));
    records.push(Uint8Array.of(0xe9, 0x8e, 0x0d, 0x0a));

    /* EXTH: fixed-layout comic metadata as kindlegen writes it from KCC's OPF metas. No 501 (cdetype):
       on recent firmware it can hide the back-to-library button; no 503: it breaks fixed-layout navigation. */
    const rec = [
      [100, o.author || 'Koma'],
      [106, now.toISOString().slice(0, 10)],
      [122, 'true'],
      [123, 'comic'],
      [124, 'none'],
      [126, `${W}x${H}`],
      [127, 'true'],
      [128, 'true'],
      [132, 'false'],
      [524, lang],
      [525, ppd === 'rtl' ? 'horizontal-rl' : 'horizontal-lr'],
      [527, ppd],
      [131, 0],
      [204, 201],
      [205, 2],
      [206, 9],
      [207, 0],
      [535, '0730-890adc2'],
      [547, 'InMemory'],
      [125, nRes],
      [201, cov],
      [203, 0],
    ];
    if (thumbOff != null) rec.push([202, thumbOff], [129, 'kindle:embed:' + b32(thumbOff, 4)]);
    const ex = exth(rec),
      title = bytes(o.title || 'manga');

    /* Record 0: PalmDOC header (uncompressed, 4096-byte text records), then the 264-byte MOBI header. */
    const head = cat([
      u16(1, 0),
      u32(text.length),
      u16(lastText, REC, 0, 0),
      bytes('MOBI'),
      u32(264, 2, 65001, (o.uid ?? Math.random() * NULL) >>> 0, 8, NULL, NULL),
      new Uint8Array(32).fill(255), // extra indexes
      u32(firstNonText, 280 + ex.length, title.length, LANG[lang] || 0, 0, 0, 8, firstRes, 0, 0, 0, 0, 0x50),
      zeros(32),
      u32(NULL, NULL, 0, 0, 0),
      zeros(8),
      u32(fdstIdx, 2, fcisIdx, 1, flisIdx, 1),
      zeros(8),
      u32(NULL, 0),
      new Uint8Array(8).fill(255),
      u32(1, ncxIdx, chunkIdx, skelIdx, NULL, NULL),
      u32(NULL, 0, NULL, 0),
    ]);
    if (head.length !== 280) throw new Error('bad MOBI header size ' + head.length);
    records[0] = cat([head, ex, title, zeros(8192)]);

    /* PalmDB: 78-byte header, then (offset, attributes, unique id) for every record, then 2 bytes of gap. */
    const N = records.length,
      t = Math.floor(now.getTime() / 1000);
    const name = new Uint8Array(32);
    name.set(
      bytes(
        String(o.title || 'manga')
          .replace(/[^\x21-\x7e]+/g, '_')
          .slice(0, 31)
      )
    );
    const table = [];
    let off = 78 + 8 * N + 2;
    records.forEach((r, i) => {
      table.push(u32(off, 2 * i));
      off += r.length;
    });
    return cat([
      name,
      u16(0, 0),
      u32(t, t, 0, 0, 0, 0),
      bytes('BOOKMOBI'),
      u32(2 * N + 1, 0),
      u16(N),
      ...table,
      zeros(2),
      ...records,
    ]);
  }

  return { build, b32, vwi };
})();
