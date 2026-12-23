// A small KF8 (AZW3 / MOBI 8) reader for the tests, written apart from src/js/azw3.js.
// It follows how KindleUnpack (mobi_header.py, mobi_index.py, mobi_k8proc.py) and Calibre read these
// files, and tests/unit/azw3.test.mjs first checks it against a file made by Amazon's kindlegen,
// so a writer bug can't hide behind a reader that makes the same mistake.

const dec = new TextDecoder();
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const be16 = (b, o) => (b[o] << 8) | b[o + 1];
const str = (b, o, n) => dec.decode(b.subarray(o, o + n));
const fromB32 = s => parseInt(s, 32);

// Variable-width integer, high bit on the last byte (forward).
function vwi(b, o) {
  let v = 0,
    n = 0;
  for (;;) {
    const x = b[o + n++];
    v = v * 128 + (x & 127);
    if (x & 128) return [v, n];
  }
}
// Backward variable-width integer at the end of a text record (trailing entry size).
function vwiBack(b) {
  let v = 0,
    shift = 0;
  for (let i = b.length - 1; i >= Math.max(0, b.length - 4); i--) {
    const x = b[i];
    v |= (x & 127) << shift;
    shift += 7;
    if (x & 128) break;
  }
  return v;
}

export function palmRecords(buf) {
  const n = be16(buf, 76),
    offs = [];
  for (let i = 0; i < n; i++) offs.push(be32(buf, 78 + 8 * i));
  offs.push(buf.length);
  return {
    name: str(buf, 0, 32).replace(/\0+$/, ''),
    type: str(buf, 60, 8),
    seed: be32(buf, 68),
    ids: offs.slice(0, n).map((_, i) => be32(buf, 78 + 8 * i + 4) & 0xffffff),
    recs: offs.slice(0, n).map((o, i) => buf.subarray(o, offs[i + 1])),
  };
}

function exthOf(r0) {
  const hlen = be32(r0, 20),
    p = 16 + hlen,
    out = new Map();
  if (str(r0, p, 4) !== 'EXTH') return out;
  let q = p + 12;
  for (let k = be32(r0, p + 8); k > 0; k--) {
    const type = be32(r0, q),
      len = be32(r0, q + 4),
      d = r0.subarray(q + 8, q + len);
    if (!out.has(type)) out.set(type, []);
    out.get(type).push(d);
    q += len;
  }
  return out;
}

function readIndex(recs, at) {
  if (at === 0xffffffff) return [];
  const h = recs[at];
  if (str(h, 0, 4) !== 'INDX') throw new Error('no INDX at ' + at);
  const nrec = be32(h, 24),
    ncncx = be32(h, 52),
    tx = be32(h, 180);
  if (str(h, tx, 4) !== 'TAGX') throw new Error('no TAGX');
  const tlen = be32(h, tx + 4),
    cbCount = be32(h, tx + 8),
    tags = [];
  for (let o = tx + 12; o < tx + tlen; o += 4) tags.push(h.subarray(o, o + 4));
  const cncx = recs.slice(at + 1 + nrec, at + 1 + nrec + ncncx);
  const cstr = off => {
    const r = cncx[Math.floor(off / 0x10000)],
      o = off % 0x10000,
      [len, n] = vwi(r, o);
    return str(r, o + n, len);
  };
  const entries = [];
  for (let k = 1; k <= nrec; k++) {
    const r = recs[at + k],
      idxt = be32(r, 20),
      count = be32(r, 24);
    if (str(r, idxt, 4) !== 'IDXT') throw new Error('no IDXT');
    const starts = [];
    for (let j = 0; j < count; j++) starts.push(be16(r, idxt + 4 + 2 * j));
    starts.push(idxt);
    for (let j = 0; j < count; j++) {
      const s = starts[j],
        nl = r[s],
        name = str(r, s + 1, nl);
      // KindleUnpack getTagMap: control bytes then values, tags read in TAGX order.
      let pos = s + 1 + nl;
      const cbs = r.subarray(pos, pos + cbCount);
      pos += cbCount;
      const plan = [];
      let ci = 0;
      for (const [tag, per, mask, end] of tags) {
        if (end === 1) {
          ci++;
          continue;
        }
        const v = cbs[ci] & mask;
        if (!v) continue;
        if (v === mask && mask.toString(2).replace(/0/g, '').length > 1) {
          const [cnt, n] = vwi(r, pos);
          pos += n;
          plan.push([tag, null, cnt]);
        } else {
          let m = mask;
          let val = v;
          while (!(m & 1)) {
            m >>= 1;
            val >>= 1;
          }
          plan.push([tag, val * per, null]);
        }
      }
      const vals = {};
      for (const [tag, nvals, nbytes] of plan) {
        const list = [];
        if (nvals != null)
          for (let i = 0; i < nvals; i++) {
            const [x, n] = vwi(r, pos);
            pos += n;
            list.push(x);
          }
        else {
          const stop = pos + nbytes;
          while (pos < stop) {
            const [x, n] = vwi(r, pos);
            pos += n;
            list.push(x);
          }
        }
        vals[tag] = list;
      }
      entries.push({ name, vals, cstr });
    }
  }
  return entries;
}

// Reads the KF8 part of a .azw3/.mobi: header, EXTH, rebuilt XHTML pages, flows, indexes, resources.
export function readKF8(buf) {
  const pdb = palmRecords(buf);
  let base = 0,
    r0 = pdb.recs[0];
  if (be32(r0, 36) < 8) {
    const b = exthOf(r0).get(121);
    if (!b) throw new Error('not a KF8 book');
    base = be32(b[0], 0);
    r0 = pdb.recs[base];
  }
  const recs = pdb.recs.slice(base);
  const head = {
    compression: be16(r0, 0),
    textLength: be32(r0, 4),
    textRecords: be16(r0, 8),
    recordSize: be16(r0, 10),
    magic: str(r0, 16, 4),
    headerLength: be32(r0, 20),
    bookType: be32(r0, 24),
    encoding: be32(r0, 28),
    version: be32(r0, 36),
    firstNonText: be32(r0, 80),
    language: be32(r0, 92),
    firstResource: be32(r0, 108),
    exthFlags: be32(r0, 128),
    fdst: be32(r0, 192),
    fdstCount: be32(r0, 196),
    fcis: be32(r0, 200),
    flis: be32(r0, 208),
    extraFlags: be32(r0, 240),
    ncx: be32(r0, 244),
    chunk: be32(r0, 248),
    skel: be32(r0, 252),
    guide: be32(r0, 260),
  };
  head.title = str(r0, be32(r0, 84), be32(r0, 88));
  if (head.compression !== 1) throw new Error('this test reader only reads uncompressed text');
  const exth = exthOf(r0);

  // Text: strip trailing entries (bits 1..15 of extra flags, then the multibyte byte for bit 0).
  const parts = [];
  for (let i = 1; i <= head.textRecords; i++) {
    let r = recs[i];
    for (let bit = 15; bit > 0; bit--)
      if (head.extraFlags & (1 << bit)) r = r.subarray(0, r.length - vwiBack(r));
    if (head.extraFlags & 1) r = r.subarray(0, r.length - ((r[r.length - 1] & 3) + 1));
    parts.push(r);
  }
  const text = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  parts.reduce((o, p) => (text.set(p, o), o + p.length), 0);

  let flows = [[0, text.length]];
  const fd = recs[head.fdst];
  if (head.fdst !== 0xffffffff && fd && str(fd, 0, 4) === 'FDST') {
    flows = [];
    for (let k = 0; k < be32(fd, 8); k++) flows.push([be32(fd, 12 + 8 * k), be32(fd, 16 + 8 * k)]);
  }
  const flow0 = text.subarray(flows[0][0], flows[0][1]);

  const skel = readIndex(recs, head.skel).map(e => ({
    name: e.name,
    count: e.vals[1][0],
    start: e.vals[6][0],
    length: e.vals[6][1],
  }));
  const frags = readIndex(recs, head.chunk).map(e => ({
    insert: +e.name,
    selector: e.cstr(e.vals[2][0]),
    file: e.vals[3][0],
    seq: e.vals[4][0],
    start: e.vals[6][0],
    length: e.vals[6][1],
  }));
  // mobi_k8proc.buildParts: skeleton, then its fragments stored right after it, inserted at their positions.
  const pages = [];
  let fp = 0;
  for (const s of skel) {
    let base = s.start + s.length,
      page = dec.decode(flow0.subarray(s.start, base));
    for (let i = 0; i < s.count; i++) {
      const f = frags[fp++],
        slice = dec.decode(flow0.subarray(base, base + f.length)),
        at = f.insert - s.start;
      page = page.slice(0, at) + slice + page.slice(at);
      base += f.length;
    }
    pages.push(page);
  }
  const ncx = readIndex(recs, head.ncx).map(e => ({
    name: e.name,
    offset: e.vals[1]?.[0],
    length: e.vals[2]?.[0],
    label: e.vals[3] ? e.cstr(e.vals[3][0]) : null,
    depth: e.vals[4]?.[0],
    posfid: e.vals[6],
  }));

  // Resources, as KindleUnpack sorts them: images, RESC (spine), FDST/FLIS/FCIS/EOF stop the list.
  // In a dual MOBI 6 + KF8 file the images sit in the first part, found from its header.
  const resRecs = base ? pdb.recs : recs,
    firstRes = base ? be32(pdb.recs[0], 108) : head.firstResource;
  const resources = [];
  let resc = null;
  for (let i = firstRes; i < resRecs.length; i++) {
    const r = resRecs[i],
      tag = str(r, 0, 4);
    if (
      ['FLIS', 'FCIS', 'FDST', 'DATP', 'BOUN', 'SRCS', 'CMET'].includes(tag) ||
      (r.length === 4 && r[0] === 0xe9)
    )
      break;
    if (tag === 'RESC') {
      const d = r.subarray(16),
        lt = d.indexOf(60), // '<'
        hdr = str(d, 0, lt),
        size = fromB32(hdr.slice(hdr.indexOf('=') + 1, hdr.indexOf('&')));
      resc = { header: hdr, words: [be32(r, 4), be32(r, 8), be32(r, 12)], xml: str(d, lt, size) };
    }
    resources.push({ index: i - firstRes, kind: r[0] === 0xff && r[1] === 0xd8 ? 'jpeg' : tag, data: r });
  }
  const cssFlows = flows.slice(1).map(([a, b]) => dec.decode(text.subarray(a, b)));
  return { pdb, head, exth, text, flows, pages, skel, frags, ncx, resources, resc, cssFlows, recs };
}

export const exthStr = (book, type) => (book.exth.get(type) ? dec.decode(book.exth.get(type)[0]) : undefined);
export const exthNum = (book, type) => (book.exth.get(type) ? be32(book.exth.get(type)[0], 0) : undefined);

export function jpegSize(b) {
  for (let i = 2; i < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1],
      len = be16(b, i + 2);
    if (m >= 0xc0 && m <= 0xc3) return [be16(b, i + 7), be16(b, i + 5)];
    i += 2 + len;
  }
  return null;
}
