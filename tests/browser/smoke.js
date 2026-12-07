/*
 * End-to-end check run inside a real browser by tests/browser/run.mjs.
 * It feeds real archives to the app (exactly as a drop would), runs real conversions,
 * then opens the books produced and resolves window.__smoke with a report.
 */
window.__smoke = (async () => {
  const report = { ok: true, checks: [] };
  const check = (name, pass, detail) => {
    report.checks.push({ name, pass: !!pass, detail });
    if (!pass) report.ok = false;
  };
  const done = () => {
    const pre = document.createElement('pre');
    pre.id = 'smoke';
    pre.textContent = JSON.stringify(report);
    document.body.append(pre);
  };
  try {
    const canvasPage = (w, h, label) =>
      new Promise(resolve => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#f4f4f4';
        x.fillRect(0, 0, w, h);
        x.strokeStyle = '#000';
        x.lineWidth = 6;
        x.strokeRect(40, 40, w - 80, h - 80);
        x.fillStyle = '#000';
        x.font = 'bold 60px sans-serif';
        x.fillText(label, 70, 130);
        c.toBlob(resolve, 'image/png');
      });
    const fixture = async (path, name) => new File([await (await fetch(path)).blob()], name);
    const opfOf = async blob => {
      const z = await JSZip.loadAsync(blob);
      return { z, opf: await z.file('OEBPS/content.opf').async('string') };
    };
    const imageSize = async blob => {
      const b = await createImageBitmap(blob);
      return `${b.width}x${b.height}`;
    };

    // A CBZ built here: 4 pages, page 3 is a double page.
    const zip = new JSZip();
    for (let i = 1; i <= 4; i++)
      zip.file(
        `Ch1/${String(i).padStart(3, '0')}.png`,
        await canvasPage(i === 3 ? 1800 : 900, 1300, 'P' + i)
      );
    await fromFiles([new File([await zip.generateAsync({ type: 'blob' })], 'Smoke Manga T01.cbz')]);
    await fromFiles([await fixture('../tests/fixtures/no-extensions.cbz', 'Smoke Manga T02.cbz')]);
    await fromFiles([await fixture('../tests/fixtures/sample.cb7', 'Smoke Manga T03.cb7')]);
    check(
      'CBZ read',
      books[0] && books[0].pages.length === 4,
      books.map(b => `${b.title}:${b.pages.length}`)
    );
    check('CBZ with extension-less images read', books[1] && books[1].pages.length === 3);
    check('7z read through libarchive', books[2] && books[2].pages.length === 4);

    Object.assign(S, {
      brand: 'Kobo',
      model: 2,
      dir: 'rtl',
      spread: 'split',
      crop: true,
      enh: true,
      fmt: 'auto',
      max: 'auto',
    });
    merge = false;
    changed();
    await convert();
    check(
      'one book per volume',
      results.length === 3,
      results.map(r => r.name)
    );
    check('Kobo gets KEPUB', results[0] && results[0].name === 'Smoke Manga T01.kepub.epub');
    const first = await opfOf(results[0].blob);
    const jpgs = Object.keys(first.z.files).filter(n => n.endsWith('.jpg'));
    check('double page split into 2 screens (4 pages -> 5 screens)', jpgs.length === 5, jpgs.length);
    check(
      'screens are exactly 1264x1680',
      (await imageSize(await first.z.file(jpgs[0]).async('blob'))) === '1264x1680'
    );
    const sides = [...first.opf.matchAll(/properties="([^"]+)"/g)]
      .map(m => m[1])
      .filter(p => p.includes('spread'));
    check(
      'halves pinned right then left',
      sides[2] === 'page-spread-right' && sides[3] === 'page-spread-left',
      sides
    );
    check('7z volume converted', results[2] && results[2].blob.size > 1000);

    merge = true;
    changed();
    await convert();
    check(
      'merge makes one book',
      results.length === 1,
      results.map(r => r.name)
    );
    check(
      'merged title',
      results[0] && results[0].name === 'Smoke Manga T01–T03.kepub.epub',
      results[0] && results[0].name
    );
    const merged = await opfOf(results[0].blob);
    const nav = await merged.z.file('OEBPS/nav.xhtml').async('string');
    check(
      'table of contents lists the 3 volumes',
      (nav.match(/<li>/g) || []).length === 3,
      nav.match(/<ol>.*<\/ol>/)?.[0]
    );

    S.max = '0.2'; // 0.2 MB, forces a split
    changed();
    await convert();
    check(
      'size limit splits into parts',
      results.length > 1,
      results.map(r => `${r.name} ${(r.blob.size / 1048576).toFixed(2)}MB`)
    );
    check(
      'parts respect the limit',
      results.every(r => r.blob.size <= 0.2 * 1048576 * 1.05)
    );

    S.max = 'auto';
    S.dir = 'webtoon';
    merge = false;
    books.splice(1);
    changed();
    await convert();
    const web = await opfOf(results[0].blob);
    check('webtoon has no spread pairing', !/page-spread/.test(web.opf));

    S.dir = 'rtl';
    S.fmt = 'cbz';
    changed();
    await convert();
    const cbz = await JSZip.loadAsync(results[0].blob);
    check('CBZ output with ComicInfo', !!cbz.file('ComicInfo.xml') && results[0].name.endsWith('.cbz'));
  } catch (e) {
    check('no exception', false, String((e && e.stack) || e));
  }
  done();
  return report;
})();
