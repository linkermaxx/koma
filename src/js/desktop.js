/*
 * Koma — desktop-only features through Tauri: native save, e-reader detection, send, books on the reader, and eject. Inactive on the web.
 */

/* ---------- desktop (Tauri) ---------- */
const T = window.__TAURI__,
  desk = !!(T && T.core);
const joinPath = (...a) => {
  const sep = a[0].includes('\\') && !a[0].includes('/') ? '\\' : '/';
  return a
    .filter(Boolean)
    .map((x, i) => (i ? x.replace(/^[\\/]+/, '') : x.replace(/[\\/]+$/, '')))
    .join(sep);
};
async function writeFile(path, blob) {
  await T.core.invoke('write_file', new Uint8Array(await blob.arrayBuffer()), {
    headers: { 'x-path': encodeURIComponent(path) },
  });
}
let readers = [];
/* Kindles read only MOBI/AZW3 over USB, so an EPUB copied by cable would not open: those go through Send to Kindle. */
const fitsReader = r => r.brand !== 'Kindle' || results.every(o => /\.azw3$/i.test(o.name));
const sendable = () => readers.find(fitsReader) || null;
async function pollReaders() {
  try {
    const r = await T.core.invoke('list_readers');
    if (JSON.stringify(r) !== JSON.stringify(readers)) {
      readers = r;
      renderResults();
    }
  } catch (e) {}
}
/* Books already on the plugged-in reader: open = list shown, ask = index waiting for delete confirmation. */
let shelf = { path: null, open: false, books: null, ask: -1 };
const mb = n => (n / 1048576).toFixed(1) + ' MB';
async function loadShelf() {
  const r = readers[0];
  if (!r) return;
  try {
    shelf.books = await T.core.invoke('list_books', { path: r.path });
  } catch (e) {
    shelf.books = [];
  }
  shelf.ask = -1;
  renderReaders();
}
function shelfHtml() {
  if (!shelf.open) return '';
  if (!shelf.books) return '<p class="meta">…</p>';
  if (!shelf.books.length) return `<p class="meta">${esc(t('booksNone'))}</p>`;
  return `<ul class="res shelf">${shelf.books
    .map((b, k) =>
      k === shelf.ask
        ? `<li><span>${esc(t('delAsk', b.name))}</span><button class="btn" data-keep>${esc(t('delNo'))}</button><button class="btn del" data-delyes="${k}">${esc(t('delYes'))}</button></li>`
        : `<li><span>${esc(b.name)}</span><small>${mb(b.size)}</small><button class="btn" data-del="${k}">${esc(t('del'))}</button></li>`
    )
    .join('')}</ul>`;
}
function renderReaders() {
  const bar = $('#readerBar');
  if (!desk || !readers.length) {
    bar.hidden = true;
    shelf = { path: null, open: false, books: null, ask: -1 };
    return;
  }
  bar.hidden = false;
  const r = readers[0],
    ok = fitsReader(r);
  if (shelf.path !== r.path) shelf = { path: r.path, open: false, books: null, ask: -1 };
  bar.innerHTML = `<b>${esc(t('readerFound', r.brand, r.name))}</b>${esc(ok ? t(results.length ? 'readerReady' : 'readerWait') : t('kindleUsb'))}
  <div class="row" style="justify-content:flex-start;margin-top:10px">${ok && results.length > 1 ? `<button class="btn pri" id="sendAll">${esc(t('sendAll', r.brand))}</button>` : ''}<button class="btn" id="shelfBtn" aria-expanded="${shelf.open}">${esc(shelf.open ? t('booksHide') : t('booksOn', r.brand))}</button><button class="btn" id="eject">${esc(t('eject'))}</button></div>${shelfHtml()}`;
}
async function deleteBook(k) {
  const b = shelf.books && shelf.books[k];
  if (!b) return;
  try {
    await T.core.invoke('delete_book', { path: b.path });
    toast(t('deleted'));
  } catch (e) {
    toast(t('delFail', String(e)));
  }
  loadShelf();
}
async function sendTo(list) {
  const r = sendable();
  if (!r) return;
  let n = 0;
  try {
    for (const o of list) {
      await writeFile(joinPath(r.path, r.folder, o.name), o.blob);
      n++;
    }
    toast(t('sent', n, r.brand));
  } catch (e) {
    toast(t('sendFail', String(e)));
  }
  if (shelf.open) loadShelf();
}
if (desk) {
  pollReaders();
  setInterval(pollReaders, 3000);
  document.addEventListener('click', async e => {
    const s = e.target.closest('[data-send]');
    if (s) sendTo([results[+s.dataset.send]]);
    if (e.target.closest('#sendAll')) sendTo(results);
    if (e.target.closest('#shelfBtn')) {
      shelf.open = !shelf.open;
      renderReaders();
      if (shelf.open) loadShelf();
    }
    const d = e.target.closest('[data-del]');
    if (d) {
      shelf.ask = +d.dataset.del;
      renderReaders();
    }
    if (e.target.closest('[data-keep]')) {
      shelf.ask = -1;
      renderReaders();
    }
    const y = e.target.closest('[data-delyes]');
    if (y) deleteBook(+y.dataset.delyes);
    if (e.target.closest('#eject')) {
      const r = readers[0];
      if (r) {
        try {
          await T.core.invoke('eject', { path: r.path });
          toast(t('ejected', r.brand));
          pollReaders();
        } catch (err) {
          toast(t('ejectFail'));
        }
      }
    }
  });
}
/* Automatic updates: a quiet check on start; nothing is shown when offline or on error. */
let update = null;
function renderUpdate() {
  const b = $('#update');
  if (!update) return;
  b.hidden = false;
  b.innerHTML = update.busy
    ? esc(t('updBusy'))
    : `${esc(t('updAvail', update.version))} — <b>${esc(t('updNow'))}</b>`;
  b.disabled = !!update.busy;
}
if (desk && T.updater) {
  T.updater
    .check()
    .then(u => {
      if (!u) return;
      update = u;
      renderUpdate();
    })
    .catch(() => {});
  $('#lang').addEventListener('click', renderUpdate);
  $('#update').addEventListener('click', async () => {
    if (!update || update.busy) return;
    update.busy = true;
    renderUpdate();
    try {
      await update.downloadAndInstall();
      await T.process.relaunch();
    } catch (e) {
      update.busy = false;
      $('#update').hidden = true;
    }
  });
}
async function saveFile(o) {
  if (desk) {
    try {
      const p = await T.dialog.save({ defaultPath: o.name });
      if (!p) return;
      await writeFile(p, o.blob);
      toast(t('saved'));
    } catch (e) {
      toast(String(e));
    }
    return;
  }
  if (dl) {
    try {
      await dl.save({ filename: o.name, data: o.blob });
      toast(t('saved'));
    } catch (e) {
      toast(e && e.code === 'declined' ? t('declined') : (e && e.message) || t('dlUnavailable'));
    }
    return;
  }
  const a = document.createElement('a'),
    u = URL.createObjectURL(o.blob);
  a.href = u;
  a.download = o.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}
let tt;
function toast(m) {
  const e = $('#toast');
  e.textContent = m;
  e.classList.add('on');
  clearTimeout(tt);
  tt = setTimeout(() => e.classList.remove('on'), 3200);
}
