/*
 * Koma — rendering the page and wiring up every control. Loaded last: it starts the app.
 */

/* ---------- render ---------- */
async function thumb(b) {
  try {
    const c = toCanvas(await loadImg(await b.pages[b.cover || 0].get())),
      s = fit(c, 88, 120);
    b.thumb = s.toDataURL('image/jpeg', 0.7);
    renderBooks();
  } catch (e) {}
}
function setBar(b) {
  const el = document.querySelector(`[data-bar="${b.id}"]`);
  if (el) el.style.width = (b.prog * 100).toFixed(1) + '%';
}
const stLabel = b =>
  b.state === 'queued'
    ? t('queued')
    : b.state === 'working'
      ? t(paused ? 'paused' : 'working')
      : b.state === 'done'
        ? '✓ ' + t('done')
        : b.state === 'stopped'
          ? t('stopped')
          : '';
function setState(b) {
  const el = document.querySelector(`[data-st="${b.id}"]`);
  if (el) {
    el.textContent = stLabel(b);
    el.className = b.state === 'done' ? 'ok' : '';
  }
}
/* Book information: a one-line summary that opens a small panel (series, volume, author, cover). */
const infoLine = b => (b.series ? b.series + (b.vol ? ' · ' + t('infoVolShort', b.vol) : '') : t('infoAdd'));
const infoPanel = b =>
  `<div class="info"><label><span>${esc(t('infoSeries'))}</span><input type="text" data-f="series" data-id="${b.id}" value="${esc(b.series || '')}" autocomplete="off"></label>
  <label class="n"><span>${esc(t('infoVol'))}</span><input type="text" inputmode="decimal" data-f="vol" data-id="${b.id}" value="${esc(b.vol || '')}" autocomplete="off"></label>
  <label><span>${esc(t('infoAuthor'))}</span><input type="text" data-f="author" data-id="${b.id}" value="${esc(b.author || '')}" placeholder="${esc(t('infoOptional'))}" autocomplete="off"></label>
  <div class="cov"><span>${esc(t('infoCover'))}</span><button type="button" class="x" data-cv="-1" data-id="${b.id}" aria-label="${esc(t('infoCoverPrev'))}" ${b.cover ? '' : 'disabled'}>‹</button><b>${esc(t('infoCoverPage', (b.cover || 0) + 1))}</b><button type="button" class="x" data-cv="1" data-id="${b.id}" aria-label="${esc(t('infoCoverNext'))}" ${(b.cover || 0) >= b.pages.length - 1 ? 'disabled' : ''}>›</button></div></div>`;
function renderBooks() {
  const n = books.length;
  $('#count').textContent = n ? t('books', n) : '';
  const showNum = merge && n > 1;
  $('#books').innerHTML = books
    .map(
      (
        b,
        idx
      ) => `<li><div class="thumb">${b.thumb ? `<img alt="" src="${b.thumb}">` : '<div class="ph"></div>'}${showNum ? `<b class="num">${idx + 1}</b>` : ''}</div>
  <div><input type="text" class="tt" value="${esc(b.title)}" data-title="${b.id}" aria-label="Title"><div class="meta"><button type="button" class="det" data-det="${b.id}" aria-expanded="${!!b.open}">${esc(infoLine(b))}</button><span>${esc(t('pages', b.pages.length))}</span><span data-st="${b.id}" class="${b.state === 'done' ? 'ok' : ''}">${esc(stLabel(b))}</span>${b.warn ? `<span class="bad">${esc(t('skipped', b.warn))}</span>` : ''}</div>
  ${b.open ? infoPanel(b) : ''}
  ${b.state && b.state !== 'idle' ? `<div class="bar"><i data-bar="${b.id}" style="width:${b.prog * 100}%"></i></div>` : ''}</div>
  <div class="acts">${n > 1 ? `<button class="x" data-mv="-1" data-id="${b.id}" aria-label="${esc(t('up'))}" ${idx === 0 || busy ? 'disabled' : ''}>↑</button><button class="x" data-mv="1" data-id="${b.id}" aria-label="${esc(t('down'))}" ${idx === n - 1 || busy ? 'disabled' : ''}>↓</button>` : ''}<button class="x" data-rm="${b.id}" aria-label="${esc(t('remove'))}">×</button></div></li>`
    )
    .join('');
  $('#mergeBox').hidden = n < 2;
  $('#order').hidden = !showNum;
  $('#oMerge').checked = merge;
  $('#mergeTitleWrap').hidden = !merge;
  $('#mergeTitle').placeholder = autoTitle(books.map(b => b.title));
  renderGo();
}
function renderGo() {
  const g = $('#go');
  $('#ctl').hidden = !busy;
  g.hidden = busy;
  $('#pauseBtn').textContent = t(paused ? 'resume' : 'pause');
  const dlMode = !busy && fresh && results.length > 0;
  g.dataset.mode = dlMode ? 'dl' : 'conv';
  g.disabled = !busy && !books.length;
  g.textContent = dlMode
    ? results.length > 1
      ? t(desk ? 'saveAllDesk' : 'downloadAll')
      : t(desk ? 'saveAs' : 'download')
    : books.length > 1 && !merge
      ? t('convertN', books.length)
      : t('convert');
  $('#staleNote').hidden = busy || fresh || !results.length;
}
function setSeg(sel, val) {
  $$(sel + ' button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === val)));
}
function renderDev() {
  const g = DEV.find(d => d.b === S.brand) || DEV[0];
  $('#brands').innerHTML = DEV.map(
    d =>
      `<button data-v="${d.b}" aria-pressed="${d.b === S.brand}">${esc(d.b === 'other' ? t('custom') : d.b)}</button>`
  ).join('');
  $('#models').innerHTML = g.m
    .map(
      (m, i) =>
        `<button class="chip" data-m="${i}" aria-pressed="${i === S.model}"><b>${esc(m[0])}</b><span>${m[1]} × ${m[2]}${m[3] ? ' · ' + esc(t('color').split(' ').pop()) : ''}</span></button>`
    )
    .join('');
  $('#models').hidden = g.b === 'other';
  $('#custom').hidden = g.b !== 'other';
  $('#cw').value = S.cw;
  $('#ch').value = S.ch;
  $('#cc').value = S.cc;
  const D = dev();
  $('#oCol').disabled = !D.color;
  $('#oCol').checked = useColor();
  $('#colorHint').textContent = t(D.color ? 'colorOn' : 'colorOff');
  $('#fmtHint').textContent = t('fmtHint', recFmt().toUpperCase());
  const how = 'how_' + D.brand + (D.brand === 'Kindle' && fmtOf() === 'azw3' ? '_usb' : '');
  $('#how').innerHTML = `<b>${esc(t('howTitle'))}</b>${esc(t(how))}`;
}
/* Small picture of what each spread mode does: source double page -> screens of the e-reader. */
function spreadPic(m) {
  const rtl = S.dir !== 'ltr',
    A = rtl ? '2' : '1',
    B = rtl ? '1' : '2',
    acc = 'var(--acc)';
  const scr = (x, inner) =>
    `<g transform="translate(${x},4)"><rect width="30" height="40" rx="4" fill="none" stroke="currentColor" stroke-width="1.5"/>${inner}</g>`;
  const lbl = (x, y, v) =>
    `<text x="${x}" y="${y}" font-size="11" font-weight="700" text-anchor="middle" fill="currentColor">${v}</text>`;
  const src = `<g transform="translate(0,10)"><rect width="52" height="34" rx="3" fill="${acc}" opacity=".18" stroke="${acc}"/><line x1="26" y1="0" x2="26" y2="34" stroke="${acc}" stroke-dasharray="2 2"/>${lbl(13, 21, A)}${lbl(39, 21, B)}</g><path d="M60 27h16m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
  const half = v =>
    `<rect x="4" y="6" width="22" height="28" rx="2" fill="${acc}" opacity=".18" stroke="${acc}"/>${lbl(15, 24, v)}`;
  const rot = `<rect x="6" y="4" width="18" height="32" rx="2" fill="${acc}" opacity=".18" stroke="${acc}"/><line x1="6" y1="20" x2="24" y2="20" stroke="${acc}" stroke-dasharray="2 2"/>`;
  const small = `<rect x="3" y="14" width="24" height="12" rx="1.5" fill="${acc}" opacity=".18" stroke="${acc}"/>`;
  const body =
    m === 'split'
      ? scr(84, half('1')) + scr(120, half('2'))
      : m === 'rotate'
        ? scr(84, rot)
        : m === 'both'
          ? scr(84, rot) + scr(120, half('1')) + scr(156, half('2'))
          : scr(84, small);
  return `<svg width="200" height="48" viewBox="0 0 200 48">${src}${body}</svg>`;
}
function renderOpts() {
  $('#spreadPic').innerHTML = spreadPic(S.spread);
  setSeg('#dirSeg', S.dir);
  setSeg('#spreadSeg', S.spread);
  setSeg('#fmtSeg', S.fmt);
  setSeg('#oriSeg', ori);
  setSeg('#maxSeg', String(S.max));
  $$('#maxSeg button').forEach(b => {
    if (/^\d+$/.test(b.dataset.v) && +b.dataset.v) b.textContent = mbLabel(+b.dataset.v);
  });
  $('#maxHint').textContent = S.max === '0' ? t('maxHintNone') : t('maxHint', mbLabel(autoMax()));
  $('#oCrop').checked = S.crop;
  $('#oEnh').checked = S.enh;
  $('#dirHint').textContent = t(S.dir === 'rtl' ? 'dirRtl' : S.dir === 'webtoon' ? 'dirWeb' : 'dirLtr');
  $('#optSpread').classList.toggle('off', S.dir === 'webtoon');
  $('#optCrop').classList.toggle('off', S.dir === 'webtoon');
  $('#spreadHint').textContent = t('spreadHint_' + S.spread);
}
function renderLang() {
  document.documentElement.lang = lang;
  $$('[data-i]').forEach(e => (e.textContent = t(e.dataset.i)));
  $('#lang').innerHTML = LANGS.map(
    ([k, l]) => `<button data-v="${k}" aria-pressed="${k === lang}">${l}</button>`
  ).join('');
}
function all() {
  renderLang();
  renderDev();
  renderOpts();
  renderBooks();
  refreshPv();
}
const changed = () => {
  save();
  fresh = false;
  renderDev();
  renderOpts();
  renderBooks();
  refreshPv();
};

/* ---------- events ---------- */
$('#lang').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v;
  if (v) {
    lang = v;
    store.set('lang', v);
    all();
  }
});
$('#brands').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v;
  if (v && v !== S.brand) {
    S.brand = v;
    S.model = 0;
    pvN = 0;
    changed();
  }
});
$('#models').addEventListener('click', e => {
  const m = e.target.closest('[data-m]');
  if (m) {
    S.model = +m.dataset.m;
    changed();
  }
});
['cw', 'ch', 'cc'].forEach(k =>
  $('#' + k).addEventListener('change', e => {
    S[k] = +e.target.value;
    changed();
  })
);
const seg = (sel, key) =>
  $(sel).addEventListener('click', e => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) {
      S[key] = v;
      pvN = 0;
      changed();
    }
  });
seg('#dirSeg', 'dir');
seg('#spreadSeg', 'spread');
$('#spreadSeg').addEventListener('click', e => {
  if (e.target.closest('button')) jumpSpread();
});
seg('#fmtSeg', 'fmt');
seg('#maxSeg', 'max');
$('#oriSeg').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v;
  if (v) {
    ori = v;
    renderOpts();
    refreshPv();
  }
});
$('#oCrop').addEventListener('change', e => {
  S.crop = e.target.checked;
  changed();
});
$('#oEnh').addEventListener('change', e => {
  S.enh = e.target.checked;
  changed();
});
$('#oCol').addEventListener('change', e => {
  S.col = e.target.checked;
  changed();
});
$('#prev').addEventListener('click', () => {
  pvN = Math.max(0, pvN - (ori === 'l' ? 2 : 1));
  refreshPv();
});
$('#next').addEventListener('click', () => {
  pvN += ori === 'l' ? 2 : 1;
  refreshPv();
});
document.addEventListener('keydown', e => {
  if (e.target.matches('input,select')) return;
  if (e.key === 'ArrowRight') $(S.dir === 'rtl' ? '#prev' : '#next').click();
  if (e.key === 'ArrowLeft') $(S.dir === 'rtl' ? '#next' : '#prev').click();
});
$('#pickF').addEventListener('click', e => {
  e.preventDefault();
  $('#fileIn').click();
});
$('#pickD').addEventListener('click', e => {
  e.preventDefault();
  $('#dirIn').click();
});
$('#fileIn').addEventListener('change', async e => {
  await fromFiles([...e.target.files]);
  e.target.value = '';
});
$('#dirIn').addEventListener('change', async e => {
  await fromDir([...e.target.files]);
  e.target.value = '';
});
const dz = $('#drop');
['dragenter', 'dragover'].forEach(k =>
  dz.addEventListener(k, e => {
    e.preventDefault();
    dz.classList.add('on');
  })
);
dz.addEventListener('dragleave', e => {
  if (!dz.contains(e.relatedTarget)) dz.classList.remove('on');
});
dz.addEventListener('drop', onDrop);
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  if (!dz.contains(e.target)) onDrop(e);
});
$('#books').addEventListener('click', e => {
  const r = e.target.closest('[data-rm]'),
    m = e.target.closest('[data-mv]'),
    d = e.target.closest('[data-det]'),
    cv = e.target.closest('[data-cv]');
  if (d) {
    const b = books.find(x => x.id == d.dataset.det);
    if (b) {
      b.open = !b.open;
      renderBooks();
      if (b.open) document.querySelector(`[data-f="series"][data-id="${b.id}"]`)?.focus();
    }
  }
  if (cv) {
    const b = books.find(x => x.id == cv.dataset.id);
    if (b) {
      b.cover = Math.max(0, Math.min(b.pages.length - 1, (b.cover || 0) + +cv.dataset.cv));
      fresh = false;
      renderBooks();
      document.querySelector(`[data-cv="${cv.dataset.cv}"][data-id="${b.id}"]`)?.focus();
      thumb(b);
    }
  }
  if (r) {
    const i = books.findIndex(x => x.id == r.dataset.rm);
    if (i > -1) {
      books[i].removed = true;
      books.splice(i, 1);
      fresh = false;
      if (i === 0) {
        cache.reset();
        pvN = 0;
      }
      renderBooks();
      refreshPv();
    }
  }
  if (m && !busy) {
    const i = books.findIndex(x => x.id == m.dataset.id),
      j = i + +m.dataset.mv;
    if (i > -1 && j >= 0 && j < books.length) {
      [books[i], books[j]] = [books[j], books[i]];
      fresh = false;
      if (i === 0 || j === 0) {
        cache.reset();
        pvN = 0;
        refreshPv();
      }
      renderBooks();
    }
  }
});
$('#books').addEventListener('input', e => {
  const f = e.target.dataset.f;
  if (f) {
    const b = books.find(x => x.id == e.target.dataset.id);
    if (b) {
      b[f] = e.target.value;
      if (f === 'author') rememberAuthor(b.series, b.author);
      if (f === 'series' && !b.author) b.author = authorOf(b.series);
      const line = document.querySelector(`[data-det="${b.id}"]`);
      if (line) line.textContent = infoLine(b);
      fresh = false;
      renderGo();
    }
    return;
  }
  const id = e.target.dataset.title;
  if (id) {
    const b = books.find(x => x.id == id);
    if (b) {
      b.title = e.target.value;
      fresh = false;
      renderGo();
    }
  }
});
$('#oMerge').addEventListener('change', e => {
  merge = e.target.checked;
  fresh = false;
  renderBooks();
});
$('#mergeTitle').addEventListener('input', () => {
  fresh = false;
  renderGo();
});
$('#go').addEventListener('click', () => {
  $('#go').dataset.mode === 'dl' ? downloadAll() : convert();
});
$('#pauseBtn').addEventListener('click', () => {
  paused = !paused;
  renderGo();
  books.forEach(setState);
});
$('#stopBtn').addEventListener('click', () => {
  stopReq = true;
  paused = false;
  renderGo();
});
$('#resList').addEventListener('click', e => {
  const b = e.target.closest('[data-r]');
  if (b && results[+b.dataset.r]) saveFile(results[+b.dataset.r]);
});
let rz;
window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(refreshPv, 150);
});
all();
