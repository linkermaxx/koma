/*
 * Koma — writing EPUB/KEPUB/AZW3/CBZ files, splitting large books, naming merged volumes. No DOM access: unit-tested in tests/.
 */

/* ---------- EPUB / CBZ ---------- */
const xml = s => esc(s);
function uuid() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      });
}
/* Landscape pairing: in a manga the right page comes first. Halves of a double page are pinned to their sides
   so they always meet; ordinary pages alternate from there; the cover and whole double pages stand alone.
   Returns 'center', 'left' or 'right' for every page (used by EPUB and AZW3 alike). */
function pageSides(imgs) {
  const rtl = S.dir === 'rtl',
    first = rtl ? 'right' : 'left',
    other = rtl ? 'left' : 'right';
  let exp = first;
  return imgs.map((b, i) => {
    if (i === 0 || b.center) {
      exp = first;
      return 'center';
    }
    if (b.half === 1) {
      exp = other;
      return first;
    }
    if (b.half === 2) {
      exp = first;
      return other;
    }
    const s = exp;
    exp = exp === first ? other : first;
    return s;
  });
}
async function buildEpub(title, imgs, toc, meta) {
  toc = toc && toc.length ? toc : [{ t: title, i: 0 }];
  meta = meta || {};
  const cov = meta.cover > 0 && meta.cover < imgs.length ? meta.cover : 0;
  const D = dev(),
    W = D.w,
    H = D.h,
    rtl = S.dir === 'rtl',
    web = S.dir === 'webtoon',
    z = new JSZip(),
    id = uuid(),
    pad = i => String(i + 1).padStart(4, '0');
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  z.file(
    'META-INF/container.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  );
  z.file(
    'OEBPS/style.css',
    `@page{margin:0}html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:#fff}img{display:block;width:${W}px;height:${H}px;margin:0}`
  );
  let man = '',
    spine = '';
  const sides = pageSides(imgs);
  imgs.forEach((b, i) => {
    const n = pad(i);
    z.file(`OEBPS/Images/p${n}.jpg`, b, { compression: 'STORE' });
    z.file(
      `OEBPS/Text/p${n}.xhtml`,
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${n}</title><meta name="viewport" content="width=${W}, height=${H}"/><link rel="stylesheet" type="text/css" href="../style.css"/></head><body><div><img src="../Images/p${n}.jpg" alt="" width="${W}" height="${H}"/></div></body></html>`
    );
    man += `<item id="i${n}" href="Images/p${n}.jpg" media-type="image/jpeg"${i === cov ? ' properties="cover-image"' : ''}/><item id="p${n}" href="Text/p${n}.xhtml" media-type="application/xhtml+xml"/>`;
    const side = sides[i] === 'center' ? 'rendition:page-spread-center' : 'page-spread-' + sides[i];
    spine += `<itemref idref="p${n}"${web ? '' : ` properties="${side}"`}/>`;
  });
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  z.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">urn:uuid:${id}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>${lang}</dc:language>${opfMeta(meta)}
<meta property="dcterms:modified">${now}</meta><meta property="rendition:layout">pre-paginated</meta><meta property="rendition:orientation">auto</meta><meta property="rendition:spread">${web ? 'none' : 'landscape'}</meta>
<meta name="cover" content="i${pad(cov)}"/><meta name="fixed-layout" content="true"/><meta name="original-resolution" content="${W}x${H}"/><meta name="book-type" content="comic"/>
<meta name="primary-writing-mode" content="${rtl ? 'horizontal-rl' : 'horizontal-lr'}"/><meta name="zero-gutter" content="true"/><meta name="zero-margin" content="true"/><meta name="region-mag" content="false"/><meta name="orientation-lock" content="none"/>
</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>${man}</manifest>
<spine toc="ncx"${rtl ? ' page-progression-direction="rtl"' : ''}>${spine}</spine></package>`
  );
  const href = e => `Text/p${pad(e.i)}.xhtml`;
  z.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${xml(title)}</title><meta name="viewport" content="width=${W}, height=${H}"/></head><body><nav epub:type="toc" id="toc"><ol>${toc.map(e => `<li><a href="${href(e)}">${xml(e.t)}</a></li>`).join('')}</ol></nav></body></html>`
  );
  z.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:uuid:${id}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${xml(title)}</text></docTitle><navMap>${toc.map((e, k) => `<navPoint id="n${k + 1}" playOrder="${k + 1}"><navLabel><text>${xml(e.t)}</text></navLabel><content src="${href(e)}"/></navPoint>`).join('')}</navMap></ncx>`
  );
  return z.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}
/* AZW3 for Kindles over USB (writer in azw3.js). thumb: a small JPEG of the cover for the library grid. */
async function buildAzw3(title, imgs, toc, thumb, meta) {
  const D = dev(),
    buf = async b => new Uint8Array(await b.arrayBuffer());
  const data = AZW3.build({
    title,
    author: meta && meta.author,
    cover: meta && meta.cover,
    lang,
    w: D.w,
    h: D.h,
    rtl: S.dir === 'rtl',
    webtoon: S.dir === 'webtoon',
    pages: await Promise.all(imgs.map(buf)),
    sides: pageSides(imgs),
    toc,
    thumb: thumb ? await buf(thumb) : null,
  });
  return new Blob([data], { type: 'application/vnd.amazon.ebook' });
}
async function buildCbz(title, imgs, meta) {
  const z = new JSZip();
  imgs.forEach((b, i) => z.file(String(i + 1).padStart(4, '0') + '.jpg', b));
  z.file('ComicInfo.xml', comicInfo(title, imgs.length, meta));
  return z.generateAsync({ type: 'blob', compression: 'STORE' });
}

/* Cut a book into n near-equal parts so none goes over the limit (3% kept for EPUB overhead). */
function splitBySize(imgs, lim) {
  const total = imgs.reduce((a, b) => a + b.size, 0);
  const n = lim && total > lim * 0.97 ? Math.ceil(total / (lim * 0.97)) : 1,
    target = total / n,
    groups = [[]];
  let cum = 0;
  for (const im of imgs) {
    const g = groups[groups.length - 1];
    if (g.length && groups.length < n && cum + im.size / 2 > target * groups.length) groups.push([]);
    groups[groups.length - 1].push(im);
    cum += im.size;
  }
  return groups;
}

/* Default combined title: shared start of the titles + first–last volume, e.g. "One Piece T01–T03". */
function autoTitle(titles) {
  if (!titles.length) return 'manga';
  const a = titles[0],
    z = titles[titles.length - 1];
  let i = 0;
  while (i < a.length && i < z.length && a[i].toLowerCase() === z[i].toLowerCase()) i++;
  let pre = a.slice(0, i);
  const sp = pre.lastIndexOf(' ');
  if (i < a.length && sp > 0) pre = pre.slice(0, sp);
  pre = pre.replace(/[\s\-–_.,(]+$/, '');
  return pre.length >= 3 && pre !== a
    ? `${pre} ${a.slice(pre.length).trim()}–${z.slice(pre.length).trim()}`
    : a;
}

/* ---------- book information: series, volume, author, cover ---------- */
/* Volume markers in file and folder names: "T01", "Tome 12", "Tomo 3", "Vol.3", "Volume 3", "v03", "#5", "n°4", "Band 2", "Book 2". */
const VOL_MARK =
  /(?:^|[\s\-–—.,(#])(?:tome|tomo|t|volumes?|vol|v|n[°ºo]|band|book|livre|#)\s*\.?\s*(\d{1,4}(?:[.,]\d+)?)(?!\d)/gi;
const trimSep = s => s.replace(/^[\s\-–—_.,:;#(]+|[\s\-–—_.,:;#(]+$/g, '').trim();
const volNum = v => String(+String(v).replace(',', '.'));
/* Guess {series, vol} from a name; vol is a string ("1", "10.5") or '' when none is found. */
function parseName(name) {
  const clean = String(name || '')
    .replace(/_+/g, ' ')
    .replace(/\[[^\]]*\]|\{[^}]*\}|\((?:19|20)\d\d\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const ms = [...clean.matchAll(VOL_MARK)],
    m = ms[ms.length - 1];
  if (m) {
    const before = trimSep(clean.slice(0, m.index).replace(/\(\s*$/, ''));
    return { series: before, vol: volNum(m[1]) };
  }
  /* No marker: a zero-padded number at the end ("Dragon Ball 07") or after a dash ("Akira - 3"). */
  const e = clean.match(/^(.+?)\s+(?:[-–—]\s*(\d{1,4}(?:[.,]\d+)?)|(0\d{1,3}(?:[.,]\d+)?))\s*$/);
  if (e) return { series: trimSep(e[1]), vol: volNum(e[2] || e[3]) };
  return { series: '', vol: '' };
}
/* Information written for one output book: the volumes it holds, and which part it is when the book is split.
   Merged volumes keep their shared series, numbered by the first volume; parts get a decimal index (3.1, 3.2…),
   or, without a series, become a series of their own named after the book. */
function jobMeta(src, title, k = 0, n = 1) {
  const s0 = (src[0] && src[0].series) || '',
    same = s0 && src.every(b => (b.series || '').trim().toLowerCase() === s0.trim().toLowerCase());
  let series = same ? s0.trim() : '',
    vol = series ? String((src[0] && src[0].vol) || '').trim() : '';
  if (vol && !isFinite(+vol.replace(',', '.'))) vol = '';
  if (vol) vol = volNum(vol);
  const author = (src.find(b => b.author && b.author.trim()) || {}).author || '';
  if (n > 1) {
    if (series && vol) {
      const d = n < 10 ? 1 : 2;
      vol = (+vol + (k + 1) / 10 ** d).toFixed(d);
    } else {
      series = series || title;
      vol = String(k + 1);
    }
  }
  return { series, vol, author: author.trim() };
}
/* OPF lines for author and series. Both forms are written: EPUB3 belongs-to-collection (Apple Books, Thorium,
   KOReader, recent readers) and calibre:series (calibre, PocketBook, and Kobo through NickelSeries / calibre). */
function opfMeta(m) {
  m = m || {};
  let o = '';
  if (m.author)
    o += `<dc:creator id="creator">${xml(m.author)}</dc:creator><meta refines="#creator" property="role" scheme="marc:relators">aut</meta>`;
  if (m.series) {
    o += `<meta property="belongs-to-collection" id="series">${xml(m.series)}</meta><meta refines="#series" property="collection-type">series</meta>`;
    if (m.vol) o += `<meta refines="#series" property="group-position">${xml(m.vol)}</meta>`;
    o += `<meta name="calibre:series" content="${xml(m.series)}"/>`;
    if (m.vol) o += `<meta name="calibre:series_index" content="${xml(m.vol)}"/>`;
  }
  return o;
}
/* ComicInfo.xml (Anansi schema: elements in schema order). Image indexes in <Pages> count from 0. */
function comicInfo(title, count, m) {
  m = m || {};
  const cov = m.cover > 0 && m.cover < count ? m.cover : 0;
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Title>${xml(title)}</Title>` +
    (m.series ? `<Series>${xml(m.series)}</Series>` : '') +
    (m.series && m.vol ? `<Number>${xml(m.vol)}</Number>` : '') +
    (m.author ? `<Writer>${xml(m.author)}</Writer>` : '') +
    `<PageCount>${count}</PageCount><Manga>${S.dir === 'rtl' ? 'YesAndRightToLeft' : 'No'}</Manga>` +
    (cov ? `<Pages><Page Image="${cov}" Type="FrontCover"/></Pages>` : '') +
    '</ComicInfo>'
  );
}
