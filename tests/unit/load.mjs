// Loads Koma's browser scripts into a Node sandbox so their pure functions can be tested.
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import JSZip from 'jszip';

export function loadKoma(files = ['i18n', 'core', 'book']) {
  const memory = new Map();
  const ctx = vm.createContext({
    JSZip,
    TextEncoder,
    crypto: webcrypto,
    console,
    Blob,
    navigator: { language: 'fr-FR' },
    localStorage: {
      getItem: k => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => memory.set(k, String(v)),
    },
    document: { querySelector: () => null, querySelectorAll: () => [] },
    window: {},
  });
  for (const f of files) {
    const url = new URL(`../../src/js/${f}.js`, import.meta.url);
    vm.runInContext(fs.readFileSync(url, 'utf8'), ctx, { filename: url.pathname });
  }
  // Top-level const/let of classic scripts live in the context's global scope.
  return name => vm.runInContext(name, ctx);
}
