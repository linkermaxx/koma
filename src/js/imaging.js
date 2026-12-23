/*
 * Koma — turning source pages into e-reader screens: crop, double pages, resize, e-ink tone, webtoon slicing.
 */

/* ---------- image pipeline ---------- */
const mk = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
/* Image type from the first bytes. Browsers can hang forever decoding a blob with no MIME type
   (pages without an extension), so every blob gets a real type, and non-images are refused at once. */
async function sniffType(blob) {
  const b = new Uint8Array(await blob.slice(0, 12).arrayBuffer()),
    s = String.fromCharCode(...b);
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (s.startsWith('\x89PNG')) return 'image/png';
  if (s.startsWith('GIF8')) return 'image/gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  if (s.slice(4, 12) === 'ftypavif' || s.slice(4, 12) === 'ftypavis') return 'image/avif';
  if (s.startsWith('BM')) return 'image/bmp';
  return null;
}
async function loadImg(blob) {
  const type = await sniffType(blob);
  if (!type) throw new Error('not an image');
  if (blob.type !== type) blob = new Blob([blob], { type });
  try {
    return await createImageBitmap(blob);
  } catch (e) {
    const u = URL.createObjectURL(blob);
    try {
      const im = new Image();
      im.src = u;
      await im.decode();
      return im;
    } finally {
      URL.revokeObjectURL(u);
    }
  }
}
function toCanvas(img) {
  const k = Math.min(1, 3600 / Math.max(img.width, img.height));
  const c = mk(img.width * k, img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  img.close && img.close();
  return c;
}
function cropBox(c) {
  const sw = 240,
    sh = Math.max(8, Math.round((c.height * sw) / c.width));
  const s = mk(sw, sh),
    x = s.getContext('2d', { willReadFrequently: true });
  x.drawImage(c, 0, 0, sw, sh);
  const d = x.getImageData(0, 0, sw, sh).data,
    ink = i => (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8 < 215;
  const row = y => {
    let n = 0;
    for (let i = 0; i < sw; i++) if (ink((y * sw + i) * 4)) n++;
    return n > sw * 0.008;
  };
  const col = xx => {
    let n = 0;
    for (let y = 0; y < sh; y++) if (ink((y * sw + xx) * 4)) n++;
    return n > sh * 0.008;
  };
  let T = 0,
    B = sh - 1,
    L = 0,
    R = sw - 1;
  while (T < B && !row(T)) T++;
  while (B > T && !row(B)) B--;
  while (L < R && !col(L)) L++;
  while (R > L && !col(R)) R--;
  const m = 0.12;
  T = Math.min(T, sh * m);
  B = Math.max(B, sh * (1 - m));
  L = Math.min(L, sw * m);
  R = Math.max(R, sw * (1 - m));
  T = Math.max(0, T - 2);
  L = Math.max(0, L - 2);
  B = Math.min(sh - 1, B + 2);
  R = Math.min(sw - 1, R + 2);
  const fx = c.width / sw,
    fy = c.height / sh;
  return {
    x: Math.floor(L * fx),
    y: Math.floor(T * fy),
    w: Math.ceil((R - L + 1) * fx),
    h: Math.ceil((B - T + 1) * fy),
  };
}
function region(c, r) {
  const o = mk(r.w, r.h);
  o.getContext('2d').drawImage(c, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  return o;
}
function rotate(c, cw) {
  const o = mk(c.height, c.width),
    x = o.getContext('2d');
  x.translate(o.width / 2, o.height / 2);
  x.rotate(cw ? Math.PI / 2 : -Math.PI / 2);
  x.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}
function fit(c, W, H) {
  const k = Math.min(W / c.width, H / c.height),
    dw = Math.round(c.width * k),
    dh = Math.round(c.height * k);
  let s = c;
  while (s.width * 0.5 > dw) {
    const h = mk(s.width * 0.5, s.height * 0.5),
      x = h.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(s, 0, 0, h.width, h.height);
    s = h;
  }
  const o = mk(W, H),
    x = o.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, H);
  x.imageSmoothingQuality = 'high';
  x.drawImage(s, Math.round((W - dw) / 2), Math.round((H - dh) / 2), dw, dh);
  return o;
}
function tone(c, gray, enh) {
  if (!gray && !enh) return;
  const x = c.getContext('2d', { willReadFrequently: true }),
    im = x.getImageData(0, 0, c.width, c.height),
    d = im.data;
  let lo = 0,
    hi = 255;
  if (enh) {
    const h = new Uint32Array(256);
    for (let p = 0; p < d.length; p += 4) h[(d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8]++;
    const cut = (d.length / 4) * 0.004;
    let a = 0;
    for (lo = 0; lo < 254 && (a += h[lo]) < cut; lo++);
    a = 0;
    for (hi = 255; hi > 1 && (a += h[hi]) < cut; hi--);
    lo = Math.min(lo, 70);
    hi = Math.max(hi, 185);
  }
  const L = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let y = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    if (enh) y = Math.pow(y, 1.2);
    L[v] = Math.round(y * 255);
  }
  for (let p = 0; p < d.length; p += 4) {
    if (gray) {
      d[p] = d[p + 1] = d[p + 2] = L[(d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8];
    } else {
      d[p] = L[d[p]];
      d[p + 1] = L[d[p + 1]];
      d[p + 2] = L[d[p + 2]];
    }
  }
  x.putImageData(im, 0, 0);
}
async function processPage(blob) {
  const D = dev(),
    rtl = S.dir === 'rtl';
  let c = toCanvas(await loadImg(blob));
  if (S.crop) c = region(c, cropBox(c));
  let parts = [c];
  const wide = c.width > c.height * 1.05;
  /* half=1/2: the two halves of a double page, in reading order; they must share one landscape spread.
    center: a whole double page (rotated or shrunk) stands alone. */
  if (wide) {
    const half = w =>
      region(c, { x: w ? Math.floor(c.width / 2) : 0, y: 0, w: Math.ceil(c.width / 2), h: c.height });
    const halves = rtl ? [half(1), half(0)] : [half(0), half(1)],
      rot = rotate(c, !rtl);
    halves[0].half = 1;
    halves[1].half = 2;
    rot.center = true;
    c.center = true;
    parts =
      S.spread === 'split'
        ? halves
        : S.spread === 'rotate'
          ? [rot]
          : S.spread === 'both'
            ? [rot, ...halves]
            : [c];
  }
  return parts.map(p => {
    const o = fit(p, D.w, D.h);
    tone(o, !useColor(), S.enh);
    o.half = p.half;
    o.center = p.center;
    o.spread = wide;
    return o;
  });
}
/* Small cover for the Kindle library grid (kindlegen makes them at most 330×470). */
async function thumbOf(blob) {
  const c = toCanvas(await loadImg(blob)),
    k = Math.min(330 / c.width, 470 / c.height, 1),
    o = mk(c.width * k, c.height * k),
    x = o.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, o.width, o.height);
  return new Promise(r => o.toBlob(r, 'image/jpeg', 0.8));
}
const encode = c => new Promise(r => c.toBlob(r, 'image/jpeg', useColor() ? 0.9 : 0.85));

/* Every book becomes a stream of finished screens. Manga/BD: page by page.
   Webtoon: images are stacked into one strip at screen width, then cut one screen at a time,
   preferably inside a blank gutter between panels; otherwise a hard cut with a small overlap. */
async function* screensOf(b, st) {
  const marks = st.marks || (st.marks = []);
  st.n = st.n | 0;
  if (S.dir !== 'webtoon') {
    for (let i = 0; i < b.pages.length; i++) {
      const p = b.pages[i];
      if (p.skip && p.skip()) {
        st.i = i + 1;
        continue;
      }
      if (p.mark) marks.push({ t: p.mark, at: st.n });
      if (p.cover) st.coverAt = st.n;
      let parts = null;
      try {
        parts = await processPage(await p.get());
      } catch (e) {
        st.warn++;
      }
      st.i = i + 1;
      if (parts)
        for (const c of parts) {
          st.n++;
          yield c;
        }
    }
    return;
  }
  const D = dev(),
    W = D.w,
    H = D.h,
    CH = 1200,
    cap = H + CH + 64,
    cx = c => c.getContext('2d', { willReadFrequently: true });
  let buf = mk(W, cap),
    alt = mk(W, cap),
    bh = 0;
  const quiet = (d, row) => {
    let mn = 255,
      mx = 0;
    for (let x = 0; x < W; x += 3) {
      const i = (row * W + x) * 4,
        v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
      if (mx - mn > 20) return false;
    }
    return true;
  };
  const shift = n => {
    const a = cx(alt);
    a.clearRect(0, 0, W, cap);
    if (bh > n) a.drawImage(buf, 0, n, W, bh - n, 0, 0, W, bh - n);
    [buf, alt] = [alt, buf];
    bh = Math.max(0, bh - n);
  };
  const trim = () => {
    if (!bh) return;
    const n = Math.min(bh, H),
      d = cx(buf).getImageData(0, 0, W, n).data;
    let y = 0;
    while (y < n && quiet(d, y)) y++;
    if (y >= bh) bh = 0;
    else if (y > 12) shift(y - 8);
  };
  const out = h => {
    const o = mk(W, H),
      x = o.getContext('2d'),
      d = cx(buf).getImageData(0, Math.max(0, h - 1), W, 1).data;
    let r = 0,
      g = 0,
      bl = 0,
      n = 0;
    for (let i = 0; i < d.length; i += 16) {
      r += d[i];
      g += d[i + 1];
      bl += d[i + 2];
      n++;
    }
    x.fillStyle = `rgb(${(r / n) | 0},${(g / n) | 0},${(bl / n) | 0})`;
    x.fillRect(0, 0, W, H);
    x.drawImage(buf, 0, 0, W, h, 0, 0, W, h);
    tone(o, !useColor(), S.enh);
    st.n++;
    return o;
  };
  function* drain(final) {
    while (true) {
      trim();
      if (bh >= H) {
        const y0 = Math.floor(H * 0.55),
          d = cx(buf).getImageData(0, y0, W, H - y0).data;
        let cut = 0,
          run = 0,
          top = 0;
        for (let y = H - 1 - y0; y >= 0; y--) {
          if (quiet(d, y)) {
            if (!run) top = y;
            if (++run >= 4) {
              cut = y0 + top + 1;
              break;
            }
          } else run = 0;
        }
        if (cut) {
          yield out(cut);
          shift(cut);
        } else {
          yield out(H);
          shift(H - Math.round(H * 0.05));
        }
      } else if (final && bh > H * 0.04) {
        yield out(bh);
        bh = 0;
      } else return;
    }
  }
  for (let i = 0; i < b.pages.length; i++) {
    const p = b.pages[i];
    if (p.skip && p.skip()) {
      st.i = i + 1;
      continue;
    }
    if (p.cover) st.coverAt = st.n;
    if (p.mark) marks.push({ t: p.mark, at: st.n });
    let img = null;
    try {
      img = await loadImg(await p.get());
    } catch (e) {
      st.warn++;
    }
    if (img) {
      const k = W / img.width;
      for (let sy = 0; sy < img.height;) {
        const sh = Math.min(Math.ceil(CH / k), img.height - sy),
          dh = Math.round((sy + sh) * k) - Math.round(sy * k);
        const x = cx(buf);
        x.imageSmoothingQuality = 'high';
        x.drawImage(img, 0, sy, img.width, sh, 0, bh, W, dh);
        bh += dh;
        sy += sh;
        yield* drain(false);
      }
      img.close && img.close();
    }
    st.i = i + 1;
  }
  yield* drain(true);
}
