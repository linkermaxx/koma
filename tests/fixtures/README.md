# Test fixtures

- `no-extensions.cbz`, `sample.cb7`: small archives read by the browser smoke test.
- `kindlegen-comic.mobi`: a three-page comic built by Amazon's kindlegen (MOBI 6 + KF8). It comes from the
  [kindling](https://github.com/open-greek/kindling) project's parity fixtures
  (`tests/fixtures/parity/simple_comic/kindlegen_reference.mobi`, MIT License, © 2026 Open Greek).
  The AZW3 unit tests read it first, to prove the test reader understands real Kindle files before it
  checks the files Koma writes.
