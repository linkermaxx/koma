# Contributing to Koma

Thanks for helping! Issues and pull requests are welcome, in French or English.

## Reporting a problem

Open an [issue](https://github.com/linkermaxx/koma/issues/new/choose) and say which e-reader, which file type
(CBZ, RAR, folder…), which settings, and what you expected. Please don't attach copyrighted books:
describe the file instead (number of pages, image format, size).

## Adding an e-reader

Screen sizes live in `DEV` in [`src/js/core.js`](src/js/core.js). Add the model with its resolution in pixels
(portrait), and whether the screen is in colour. USB detection for the desktop app is `detect()` in
[`src-tauri/src/lib.rs`](src-tauri/src/lib.rs).

## Working on the code

The converter is plain HTML, CSS and JavaScript in `src/`, with no build step. Scripts are loaded in order by
`index.html` and share one global scope; `book.js` has no DOM code and is unit-tested in Node.

```bash
npm install
npm test              # unit tests
npm run test:browser  # end-to-end conversions in headless Chrome
npm run format        # Prettier
npm run dev           # desktop app (needs Rust: https://rustup.rs)
```

For the web version alone, serve `src/` locally, e.g. `python3 -m http.server -d src`.

Before opening a pull request: run `npm run format`, `npm test` and `npm run test:browser`, and add a line under
*Unreleased* in [CHANGELOG.md](CHANGELOG.md) if users will notice the change.

## Scope

Koma converts files the user already has. Features that download content from websites won't be accepted.
