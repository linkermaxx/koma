/*
 * Koma — small helpers, saved preferences, current language, e-reader models and app state.
 */

const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)];
const esc = s =>
  String(s).replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('koma.' + k);
      return v == null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('koma.' + k, JSON.stringify(v));
    } catch (e) {}
  },
};
let lang = store.get('lang', (navigator.language || 'fr').slice(0, 2));
if (!I18N[lang]) lang = 'en';
const t = (k, ...a) => {
  let s = I18N[lang][k] ?? I18N.en[k] ?? k;
  a.forEach((v, i) => (s = s.replace('{' + i + '}', v)));
  return s;
};

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- devices ---------- */
const DEV = [
  {
    b: 'Kobo',
    f: 'kepub',
    m: [
      ['Clara BW / HD / 2E', 1072, 1448],
      ['Clara Colour', 1072, 1448, 1],
      ['Libra 2 / H2O', 1264, 1680],
      ['Libra Colour', 1264, 1680, 1],
      ['Sage', 1440, 1920],
      ['Elipsa 2E', 1404, 1872],
    ],
  },
  {
    b: 'Kindle',
    f: 'epub',
    m: [
      ['Kindle (2022+)', 1072, 1448],
      ['Paperwhite (2021)', 1236, 1648],
      ['Paperwhite (2024)', 1264, 1680],
      ['Colorsoft', 1264, 1680, 1],
      ['Oasis', 1264, 1680],
      ['Scribe', 1860, 2480],
    ],
  },
  {
    b: 'PocketBook',
    f: 'epub',
    m: [
      ['Verse / Verse Pro', 1072, 1448],
      ['Era', 1264, 1680],
      ['Era Color', 1264, 1680, 1],
      ['InkPad 4', 1404, 1872],
      ['InkPad Color 3', 1404, 1872, 1],
    ],
  },
  {
    b: 'Tolino',
    f: 'epub',
    m: [
      ['Shine 4 / 5', 1072, 1448],
      ['Vision 6', 1264, 1680],
      ['Epos 3', 1404, 1872],
    ],
  },
  {
    b: 'Boox',
    f: 'epub',
    m: [
      ['Go 6 / Poke 5', 1072, 1448],
      ['Page / Leaf 3', 1264, 1680],
      ['Go Color 7', 1264, 1680, 1],
      ['Note Air', 1404, 1872],
    ],
  },
  {
    b: 'Nook',
    f: 'epub',
    m: [
      ['GlowLight 4', 1072, 1448],
      ['GlowLight 4 Plus', 1404, 1872],
    ],
  },
  { b: 'other', f: 'epub', m: [] },
];

/* ---------- state ---------- */
const S = Object.assign(
  {
    brand: 'Kobo',
    model: 2,
    cw: 1264,
    ch: 1680,
    cc: 0,
    dir: 'rtl',
    spread: 'split',
    crop: true,
    enh: true,
    col: false,
    fmt: 'auto',
    max: 'auto',
  },
  store.get('opts', {})
);
const books = [];
let busy = false,
  ori = 'p',
  pvN = 0,
  uid = 0,
  paused = false,
  stopReq = false,
  fresh = false,
  results = [],
  merge = false;
const save = () => {
  const { brand, model, cw, ch, cc, dir, spread, crop, enh, col, fmt, max } = S;
  store.set('opts', { brand, model, cw, ch, cc, dir, spread, crop, enh, col, fmt, max });
};
/* Auto limit: Send to Kindle accepts up to 200 MB; Kindles also choke on very large AZW3, so 400 MB by cable;
   Kobo and others choke on very large fixed-layout books, 500 MB stays safe. */
const autoMax = () => (dev().brand === 'Kindle' ? (fmtOf() === 'azw3' ? 400 : 200) : 500);
const maxMB = () => (S.max === 'auto' ? autoMax() : +S.max);
const mbLabel = v =>
  v >= 1000 ? v / 1000 + (lang === 'en' ? ' GB' : ' Go') : v + (lang === 'en' ? ' MB' : ' Mo');
function dev() {
  const g = DEV.find(d => d.b === S.brand) || DEV[0];
  if (g.b === 'other')
    return {
      brand: 'other',
      name: t('customName'),
      w: +S.cw || 1264,
      h: +S.ch || 1680,
      color: !!+S.cc,
      f: 'epub',
    };
  const m = g.m[Math.min(S.model, g.m.length - 1)];
  return { brand: g.b, name: g.b + ' ' + m[0], w: m[1], h: m[2], color: !!m[3], f: g.f };
}
const onDesk = () => !!(window.__TAURI__ && window.__TAURI__.core);
/* Kindles open AZW3 copied by cable (desktop app); on the web the EPUB goes through Send to Kindle. */
const recFmt = () => (dev().brand === 'Kindle' && onDesk() ? 'azw3' : dev().f);
const fmtOf = () => (S.fmt === 'auto' ? recFmt() : S.fmt);
const useColor = () => dev().color && S.col;
