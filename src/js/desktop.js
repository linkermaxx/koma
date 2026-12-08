/*
 * Koma — desktop-only features through Tauri: native save, e-reader detection, send and eject. Inactive on the web.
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
function renderReaders() {
  const bar = $('#readerBar');
  if (!desk || !readers.length) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const r = readers[0],
    ok = fitsReader(r);
  bar.innerHTML = `<b>${esc(t('readerFound', r.brand, r.name))}</b>${esc(ok ? t(results.length ? 'readerReady' : 'readerWait') : t('kindleUsb'))}
  <div class="row" style="justify-content:flex-start;margin-top:10px">${ok && results.length > 1 ? `<button class="btn pri" id="sendAll">${esc(t('sendAll', r.brand))}</button>` : ''}<button class="btn" id="eject">${esc(t('eject'))}</button></div>`;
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
}
if (desk) {
  pollReaders();
  setInterval(pollReaders, 3000);
  document.addEventListener('click', async e => {
    const s = e.target.closest('[data-send]');
    if (s) sendTo([results[+s.dataset.send]]);
    if (e.target.closest('#sendAll')) sendTo(results);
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
