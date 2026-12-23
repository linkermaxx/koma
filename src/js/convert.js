/*
 * Koma — the conversion queue (pause, stop, merge) and the results list.
 */

/* ---------- convert & save ---------- */
const mergeTitle = () => $('#mergeTitle').value.trim() || autoTitle(books.map(b => b.title));
const safeName = s => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'manga';
/* One job per output book: every volume alone, or all of them chained when "combine" is on. */
function jobs() {
  return merge && books.length > 1
    ? [{ title: mergeTitle(), src: books.slice() }]
    : books.map(b => ({ title: b.title, src: [b] }));
}
async function convert() {
  if (busy || !books.length) return;
  busy = true;
  paused = false;
  stopReq = false;
  fresh = false;
  results = [];
  const f = fmtOf(),
    ext = { kepub: '.kepub.epub', cbz: '.cbz', azw3: '.azw3' }[f] || '.epub',
    list = jobs();
  books.forEach(b => {
    b.prog = 0;
    b.warn = 0;
    b.state = 'queued';
  });
  renderBooks();
  renderResults();
  for (const job of list) {
    if (stopReq) break;
    const pages = [],
      spans = [];
    for (const b of job.src) {
      spans.push({ b, o: pages.length, n: b.pages.length });
      b.pages.forEach((p, i) =>
        pages.push({
          get: p.get,
          name: p.name,
          mark: job.src.length > 1 && i === 0 ? b.title : p.mark,
          cover: b === job.src[0] && i === (b.cover || 0),
          skip: () => b.removed || stopReq,
        })
      );
    }
    const st = { warn: 0, i: 0, n: 0, marks: [] },
      imgs = [];
    const tick = () => {
      let cur = null;
      for (const s of spans) {
        const v = Math.min(1, Math.max(0, (st.i - s.o) / s.n));
        s.b.prog = v;
        setBar(s.b);
        const ns = s.b.removed ? s.b.state : st.i > s.o ? 'working' : 'queued';
        if (v < 1 && st.i > s.o) cur = s;
        if (ns !== s.b.state) {
          s.b.state = ns;
          setState(s.b);
        }
      }
      const c = cur || spans[spans.length - 1];
      $('#ctlMsg').textContent = paused
        ? t('paused')
        : t('progress', c.b.title, Math.min(c.n, Math.max(1, st.i - c.o)), c.n);
    };
    tick();
    for await (const c of screensOf({ pages }, st)) {
      const bl = await encode(c);
      bl.half = c.half;
      bl.center = c.center;
      imgs.push(bl);
      tick();
      await sleep(0);
      if (paused) {
        tick();
        while (paused && !stopReq) await sleep(150);
        tick();
      }
      if (stopReq) break;
    }
    if (stopReq) break;
    if (job.src.length === 1) job.src[0].warn = st.warn;
    tick();
    if (imgs.length) {
      // AZW3 adds a fixed ~40 KB per file (header padding, spine record, thumbnail): keep room for it.
      const lim = maxMB() * 1048576,
        groups = splitBySize(imgs, lim && f === 'azw3' ? Math.max(lim - 65536, lim / 2) : lim),
        n = groups.length;
      let start = 0;
      for (let k = 0; k < n; k++) {
        const len = groups[k].length,
          title = n > 1 ? `${job.title} (${t('part', k + 1, n)})` : job.title;
        const toc = st.marks
          .filter((m, q, a) => m.at >= start && m.at < start + len && !(a[q + 1] && a[q + 1].at === m.at))
          .map(m => ({ t: m.t, i: m.at - start }));
        if (!toc.length || toc[0].i !== 0) toc.unshift({ t: title, i: 0 });
        const at = (st.coverAt || 0) - start,
          meta = { ...jobMeta(job.src, job.title, k, n), cover: at > 0 && at < len ? at : 0 };
        const blob =
          f === 'cbz'
            ? await buildCbz(title, groups[k], meta)
            : f === 'azw3'
              ? await buildAzw3(title, groups[k], toc, await thumbOf(groups[k][meta.cover]), meta)
              : await buildEpub(title, groups[k], toc, meta);
        results.push({
          blob,
          name: (n > 1 ? `${safeName(job.title)} (${k + 1}-${n})` : safeName(job.title)) + ext,
        });
        start += len;
      }
    }
    job.src.forEach(b => {
      if (!b.removed) {
        b.state = 'done';
        setState(b);
      }
    });
    renderResults();
  }
  books.forEach(b => {
    if (b.state !== 'done') b.state = stopReq ? 'stopped' : 'idle';
  });
  busy = false;
  paused = false;
  fresh = !stopReq && results.length > 0;
  renderBooks();
  renderResults();
}
function renderResults() {
  $('#results').hidden = !results.length;
  const rd = sendable();
  $('#resList').innerHTML = results
    .map(
      (o, k) =>
        `<li><span>${esc(o.name)}</span><small>${(o.blob.size / 1048576).toFixed(1)} MB</small>${rd ? `<button class="btn" data-send="${k}">${esc(t('sendTo', rd.brand))}</button>` : ''}<button class="btn pri" data-r="${k}">${esc(t(desk ? 'saveAs' : 'download'))}</button></li>`
    )
    .join('');
  renderReaders();
  renderGo();
}
async function downloadAll() {
  if (desk) {
    const dir = await T.dialog.open({ directory: true }).catch(() => null);
    if (!dir) return;
    try {
      for (const o of results) await writeFile(joinPath(dir, o.name), o.blob);
      toast(t('savedN', results.length));
    } catch (e) {
      toast(String(e));
    }
    return;
  }
  if (results.length === 1) return saveFile(results[0]);
  const z = new JSZip();
  results.forEach(o => z.file(o.name, o.blob, { compression: 'STORE' }));
  saveFile({
    name: t('zipName') + '.zip',
    blob: await z.generateAsync({ type: 'blob', compression: 'STORE' }),
  });
}
let dl = null;
if (window.claude && typeof window.claude.use === 'function')
  window.claude
    .use('downloads')
    .then(d => {
      dl = d;
    })
    .catch(() => {});
