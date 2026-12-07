/*
 * Koma — the live e-reader preview.
 */

/* ---------- preview ---------- */
const cache = {
  sig: '',
  screens: [],
  urls: [],
  it: null,
  done: false,
  lock: Promise.resolve(),
  reset() {
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.sig = '';
    this.screens = [];
    this.urls = [];
    this.it = null;
    this.done = false;
  },
};
const sig = () =>
  JSON.stringify([books[0] && books[0].id, dev(), S.dir, S.spread, S.crop, S.enh, useColor()]);
let pvJob = 0;
function screensUpTo(n) {
  return (cache.lock = cache.lock
    .then(async () => {
      const b = books[0];
      if (!b) return;
      if (cache.sig !== sig()) {
        cache.reset();
        cache.sig = sig();
        cache.it = screensOf(b, { warn: 0, i: 0 });
      }
      const s0 = cache.sig,
        it = cache.it;
      while (!cache.done && cache.screens.length <= n) {
        const r = await it.next();
        if (cache.sig !== s0) return;
        if (r.done) {
          cache.done = true;
          break;
        }
        const u = URL.createObjectURL(await encode(r.value));
        cache.urls.push(u);
        cache.screens.push({ u, spread: !!r.value.spread, half: r.value.half });
      }
    })
    .catch(() => {}));
}
async function refreshPv() {
  const job = ++pvJob,
    D = dev(),
    box = $('#dev');
  const land = ori === 'l';
  box.classList.toggle('land', land);
  const maxH = Math.min(520, window.innerHeight * 0.6),
    maxW = Math.min(380, $('.pv').clientWidth - 60);
  let sw, sh;
  if (!land) {
    sh = Math.min(maxH, (maxW * D.h) / D.w);
    sw = (sh * D.w) / D.h;
  } else {
    const totW = Math.min($('.pv').clientWidth - 80, 520);
    sw = totW / 2;
    sh = (sw * D.h) / D.w;
  }
  const scr = u =>
    `<div class="scr" style="width:${sw | 0}px;height:${sh | 0}px">${u ? `<img alt="" src="${u}">` : `<div class="ph">${esc(t('pvEmpty'))}</div>`}</div>`;
  $('#devInfo').textContent = t('devInfo', D.name, D.w, D.h);
  if (!books.length) {
    $('#pvBadge').hidden = true;
    box.innerHTML = land ? scr() + scr('') : scr();
    $('#pos').textContent = '–';
    $('#prev').disabled = $('#next').disabled = true;
    return;
  }
  const step = land ? 2 : 1;
  await screensUpTo(pvN + step);
  if (job !== pvJob) return;
  if (pvN >= cache.screens.length) pvN = Math.max(0, cache.screens.length - step);
  const A = cache.screens[pvN],
    B = cache.screens[pvN + 1],
    a = A && A.u,
    b = B && B.u;
  $('#pvBadge').hidden = !((A && A.spread) || (land && B && B.spread));
  box.innerHTML = land ? (S.dir === 'rtl' ? scr(b) + scr(a) : scr(a) + scr(b)) : scr(a);
  if (land && !b) box.querySelectorAll('.ph').forEach(p => (p.textContent = ''));
  $('#pos').textContent = t('screen', land && b ? pvN + 1 + '–' + (pvN + 2) : pvN + 1);
  $('#prev').disabled = pvN === 0;
  $('#next').disabled = pvN + step >= cache.screens.length && cache.done;
}

/* Show the first double page so each spread mode can be seen at work (looks through up to ~200 screens). */
async function jumpSpread() {
  if (!books.length || S.dir === 'webtoon') return;
  let want = 0;
  while (true) {
    await screensUpTo(want);
    const k = cache.screens.findIndex(x => x.spread);
    if (k >= 0) {
      pvN = k;
      break;
    }
    if (cache.done || cache.screens.length > 200) {
      toast(t('noSpread'));
      break;
    }
    want = cache.screens.length + 3;
  }
  refreshPv();
}
