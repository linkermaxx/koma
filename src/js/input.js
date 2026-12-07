/*
 * Koma — reading what the user drops: CBZ/ZIP (JSZip), CBR/RAR/7z (libarchive), folders and loose images.
 */

/* ---------- input ---------- */
const IMG = /\.(jpe?g|jpe|jfif|png|webp|gif|bmp|avif)$/i,
  ARC = /\.(cbz|cbr|cb7|zip|rar|7z)$/i,
  NOTIMG = /\.(xml|txt|json|nfo|html?|db|ini|url|md|pdf|sfv|nzb)$/i;
const ok = n => !/(^|\/)(__MACOSX|\.)/.test(n.replace(/^(\.\/)+/, ''));
const nsort = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
/* Pick image entries; if none have an image extension (some scans ship without), try every non-text file: unreadable ones are skipped later. */
const pickImages = list => {
  let out = list.filter(p => ok(p.name) && IMG.test(p.name));
  if (!out.length) out = list.filter(p => ok(p.name) && !NOTIMG.test(p.name) && p.size > 2048);
  return out.sort(nsort);
};
async function zipPages(blob, prefix = '') {
  const z = await JSZip.loadAsync(blob),
    all = [];
  z.forEach((p, e) => {
    if (!e.dir)
      all.push({
        name: prefix + p,
        size: (e._data && e._data.uncompressedSize) || 1e4,
        get: () => e.async('blob'),
      });
  });
  return pickImages(all);
}
/* libarchive (WebAssembly, shipped next to the page) reads RAR, RAR5, 7z and ZIPs JSZip rejects. */
let LA = null;
const la = () =>
  LA ||
  (LA = import(new URL('vendor/libarchive.js', document.baseURI).href)
    .then(m => {
      m.Archive.init({ workerUrl: new URL('./vendor/worker-bundle.js', document.baseURI).href });
      return m.Archive;
    })
    .catch(e => {
      LA = null;
      throw e;
    }));
/* Extract the whole archive once on first use (per-file extraction re-reads the archive each time, very slow on solid RARs). */
async function laPages(blob, prefix = '') {
  const A = await la(),
    file = blob instanceof File ? blob : new File([blob], 'archive'),
    arc = await A.open(file),
    arr = await arc.getFilesArray();
  let all = null;
  const files = () =>
    all ||
    (all = arc
      .extractFiles()
      .then(() => arc.getFilesArray())
      .then(l => new Map(l.map(x => [x.path + x.file.name, x.file]))));
  return pickImages(
    arr.map(x => {
      const key = x.path + x.file.name;
      return { name: prefix + key, size: x.file.size, get: async () => (await files()).get(key) };
    })
  );
}
async function archivePages(blob, prefix = '') {
  const h = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  let pages = [];
  if (h[0] === 0x50 && h[1] === 0x4b) {
    try {
      pages = await zipPages(blob, prefix);
    } catch (e) {}
  }
  if (!pages.length) {
    try {
      pages = await laPages(blob, prefix);
    } catch (e) {
      console.warn(e);
      if (!pages.length) throw e;
    }
  }
  return pages;
}
/* Authors are remembered per series, so the next volume of a series gets its author back. */
const authorOf = series => (series && store.get('authors', {})[series.trim().toLowerCase()]) || '';
function rememberAuthor(series, author) {
  if (!series || !series.trim()) return;
  const all = store.get('authors', {});
  if (author.trim()) all[series.trim().toLowerCase()] = author.trim();
  else delete all[series.trim().toLowerCase()];
  store.set('authors', all);
}
const base = n => n.split('/').pop().replace(ARC, '').replace(/[_]+/g, ' ').trim();
async function addBook(title, pages) {
  if (!pages.length) {
    toast(t('noImages', title));
    return;
  }
  const g = parseName(title);
  books.push({
    id: ++uid,
    title,
    pages,
    prog: 0,
    warn: 0,
    thumb: null,
    state: 'idle',
    series: g.series,
    vol: g.vol,
    author: authorOf(g.series),
    cover: 0,
  });
  fresh = false;
  pvN = 0;
  cache.reset();
  renderBooks();
  thumb(books[books.length - 1]);
  refreshPv();
}
const fsort = (a, b) =>
  (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
async function fromFiles(list) {
  list = [...list].sort(fsort);
  const loose = [];
  for (const f of list) {
    if (ARC.test(f.name)) {
      toast(t('readingFile', f.name));
      try {
        await addBook(base(f.name), await archivePages(f));
      } catch (e) {
        toast(t('badArchive', f.name));
      }
    } else if (IMG.test(f.name)) loose.push({ name: f.webkitRelativePath || f.name, get: async () => f });
  }
  if (loose.length) {
    const groups = {};
    for (const p of loose) {
      const k = p.name.includes('/') ? p.name.split('/')[0] : 'Images';
      (groups[k] = groups[k] || []).push(p);
    }
    for (const k in groups) await addBook(k, groups[k].sort(nsort));
  }
}
/* A folder is one book; each chapter (sub-folder or archive inside) gets a table-of-contents entry. */
async function fromDir(list) {
  const groups = {};
  for (const f of list) {
    const top = (f.webkitRelativePath || f.name).split('/')[0];
    (groups[top] = groups[top] || []).push(f);
  }
  for (const k of Object.keys(groups).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const fs = groups[k].sort(fsort);
    let pages = [],
      lastDir = '';
    for (const f of fs) {
      const p = f.webkitRelativePath;
      if (!ok(p)) continue;
      if (IMG.test(p)) {
        const dir = p.slice(0, p.lastIndexOf('/')),
          pg = { name: p, get: async () => f };
        if (dir !== lastDir) {
          lastDir = dir;
          if (dir.includes('/')) pg.mark = dir.split('/').pop();
        }
        pages.push(pg);
      } else if (ARC.test(p)) {
        toast(t('readingFile', f.name));
        try {
          const ps = await archivePages(f, p + '/');
          if (ps.length) ps[0].mark = base(p);
          pages = pages.concat(ps);
        } catch (e) {
          toast(t('badArchive', f.name));
        }
      }
    }
    await addBook(k, pages);
  }
}
function readEntry(e, path) {
  return new Promise(res => {
    if (e.isFile)
      e.file(
        f => {
          Object.defineProperty(f, 'webkitRelativePath', { value: path + f.name });
          res([f]);
        },
        () => res([])
      );
    else {
      const r = e.createReader(),
        all = [];
      const next = () =>
        r.readEntries(
          async es => {
            if (!es.length) {
              const nested = await Promise.all(all.map(x => readEntry(x, path + e.name + '/')));
              res(nested.flat());
            } else {
              all.push(...es);
              next();
            }
          },
          () => res([])
        );
      next();
    }
  });
}
async function onDrop(ev) {
  ev.preventDefault();
  $('#drop').classList.remove('on');
  const items = [...(ev.dataTransfer.items || [])]
    .map(i => i.webkitGetAsEntry && i.webkitGetAsEntry())
    .filter(Boolean);
  if (!items.length) return fromFiles([...ev.dataTransfer.files]);
  const files = [],
    dirs = [];
  for (const e of items) {
    if (e.isDirectory) dirs.push(...(await readEntry(e, '')));
    else files.push(...(await readEntry(e, '')));
  }
  for (const f of files) Object.defineProperty(f, 'webkitRelativePath', { value: '' });
  if (files.length) await fromFiles(files);
  if (dirs.length) await fromDir(dirs);
}
