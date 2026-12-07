// Runs tests/browser/smoke.js in headless Chrome against the real app in src/,
// driving Chrome through the DevTools protocol (real time, real decoders).
// Usage: npm run test:browser   (set CHROME=/path/to/chrome if it isn't found)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const chrome = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
]
  .filter(Boolean)
  .find(c => fs.existsSync(c));
if (!chrome) {
  console.error('Chrome not found. Set CHROME=/path/to/chrome.');
  process.exit(1);
}

// A throwaway copy of the page with the test added, next to the real one so relative paths work.
const page = path.join(root, 'src', '__smoke.html');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
fs.writeFileSync(page, html.replace('</body>', '<script src="../tests/browser/smoke.js"></script>\n</body>'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'koma-chrome-'));
const proc = spawn(
  chrome,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--allow-file-access-from-files',
    pathToFileURL(page).href,
  ],
  { stdio: 'ignore' }
);
const cleanup = () => {
  proc.kill();
  fs.rmSync(page, { force: true });
  setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 500);
};
const fail = msg => {
  console.error(msg);
  cleanup();
  process.exit(1);
};
const timer = setTimeout(() => fail('Timed out after 5 minutes.'), 300000);

// Chrome writes its debugging port to DevToolsActivePort in the profile folder.
const portFile = path.join(profile, 'DevToolsActivePort');
for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await new Promise(r => setTimeout(r, 100));
if (!fs.existsSync(portFile)) fail('Chrome did not start.');
const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
let target;
for (let i = 0; i < 50 && !target; i++) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  target = list.find(t => t.type === 'page' && t.url.includes('__smoke.html'));
  if (!target) await new Promise(r => setTimeout(r, 100));
}
if (!target) fail('Test page not found.');

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) pending.get(m.id)(m);
  if (m.method === 'Runtime.exceptionThrown')
    console.error('Page error:', m.params.exceptionDetails.exception?.description);
});
const send = (method, params) =>
  new Promise(r => {
    pending.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
await send('Runtime.enable');
let res;
for (let i = 0; i < 100; i++) {
  res = await send('Runtime.evaluate', {
    expression: 'window.__smoke ? window.__smoke.then(r => JSON.stringify(r)) : null',
    awaitPromise: true,
  });
  if (res.result?.result?.value) break;
  await new Promise(r => setTimeout(r, 100));
}
clearTimeout(timer);
const value = res.result?.result?.value;
if (!value) fail('The smoke test did not run: ' + JSON.stringify(res.result || res.error));
const report = JSON.parse(value);
for (const c of report.checks) {
  console.log(`${c.pass ? '✔' : '✖'} ${c.name}${c.pass ? '' : '  → ' + JSON.stringify(c.detail)}`);
}
console.log(
  report.ok ? `\nAll ${report.checks.length} browser checks passed.` : '\nSome browser checks failed.'
);
ws.close();
cleanup();
process.exit(report.ok ? 0 : 1);
