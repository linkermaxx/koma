# Changelog

Notable changes to Koma. Format: [Keep a Changelog](https://keepachangelog.com/), versions: [SemVer](https://semver.org/).

## [Unreleased]

### Added

- Desktop app: a *Books on your e-reader* list shows the books already on the plugged-in reader, with their size, and lets you delete one after confirming.
- Desktop app: ejecting the e-reader now also works on Windows.
- Desktop app: automatic updates. When a new version is out, a banner offers to install it and restart (from the next version on: 0.1.0 has to be updated by hand once).

## [0.1.0] - 2026-12-07

First release.

### Added

- Reads CBZ, CBR, ZIP, RAR, RAR5, 7z, folders and loose images (also pages without file extensions).
- Writes KEPUB (Kobo), fixed-layout EPUB (Kindle, PocketBook, Tolino, Boox, Nook) and CBZ.
- Pages sized for about thirty e-reader models, or a custom size.
- Manga (right to left), comics (left to right) and webtoon (vertical strip cut between panels) modes.
- Double pages: split, rotate, both, or fit; portrait shows one page, landscape shows two.
- Margin trimming, e-ink contrast, colour for colour screens.
- Merging several volumes into one book with a table of contents.
- Splitting large books under a size limit (some e-readers fail above 1 GB).
- Pause, stop and live preview on an e-reader frame.
- French, English and Spanish.
- Desktop app (macOS, Windows, Linux): saves anywhere, sends books to a USB e-reader and ejects it.

[Unreleased]: https://github.com/linkermaxx/koma/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/linkermaxx/koma/releases/tag/v0.1.0
