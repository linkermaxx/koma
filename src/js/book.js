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
async function buildEpub(title, imgs, toc) {
  toc = toc && toc.length ? toc : [{ t: title, i: 0 }];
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
    man += `<item id="i${n}" href="Images/p${n}.jpg" media-type="image/jpeg"${i ? '' : ' properties="cover-image"'}/><item id="p${n}" href="Text/p${n}.xhtml" media-type="application/xhtml+xml"/>`;
    const side = sides[i] === 'center' ? 'rendition:page-spread-center' : 'page-spread-' + sides[i];
    spine += `<itemref idref="p${n}"${web ? '' : ` properties="${side}"`}/>`;
  });
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  z.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">urn:uuid:${id}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>${lang}</dc:language>
<meta property="dcterms:modified">${now}</meta><meta property="rendition:layout">pre-paginated</meta><meta property="rendition:orientation">auto</meta><meta property="rendition:spread">${web ? 'none' : 'landscape'}</meta>
<meta name="cover" content="i0001"/><meta name="fixed-layout" content="true"/><meta name="original-resolution" content="${W}x${H}"/><meta name="book-type" content="comic"/>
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
async function buildAzw3(title, imgs, toc, thumb) {
  const D = dev(),
    buf = async b => new Uint8Array(await b.arrayBuffer());
  const data = AZW3.build({
    title,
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
async function buildCbz(title, imgs) {
  const z = new JSZip();
  imgs.forEach((b, i) => z.file(String(i + 1).padStart(4, '0') + '.jpg', b));
  z.file(
    'ComicInfo.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo><Title>${xml(title)}</Title><PageCount>${imgs.length}</PageCount><Manga>${S.dir === 'rtl' ? 'YesAndRightToLeft' : 'No'}</Manga></ComicInfo>`
  );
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
