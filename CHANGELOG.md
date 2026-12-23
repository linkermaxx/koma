# Changelog

Notable changes to Koma. Format: [Keep a Changelog](https://keepachangelog.com/), versions: [SemVer](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-23

### Added

- Book information: series and volume number guessed from file and folder names ("One Piece T01", "Berserk - Tome 12", "Vol.3", "v03", "#5"…), and an optional author remembered per series, all editable in a small panel under each book. Written to EPUB/KEPUB (EPUB3 `belongs-to-collection` and `calibre:series`) and to ComicInfo.xml (`Series`, `Number`, `Writer`). Merged volumes keep their series; split parts get their own index (3.1, 3.2…).
- Cover choice: any page of a book can be its cover (first page by default).
- Desktop app: a *Books on your e-reader* list shows the books already on the plugged-in reader, with their size, and lets you delete one after confirming.
- Desktop app: ejecting the e-reader now also works on Windows.
- Desktop app: automatic updates. When a new version is out, a banner offers to install it and restart (from the next version on: 0.1.0 has to be updated by hand once).
- AZW3 (KF8) output for Kindles, written in the browser with no kindlegen or Calibre: fixed-layout comic pages at
  the screen size, right-to-left manga, double-page pairing in landscape, cover and library thumbnail, table of
  contents for merged volumes, size splitting.
- Desktop app: Kindles get AZW3 automatically and can receive books over USB (*Send to the Kindle* puts them in
  the `documents` folder). On the web, Kindles keep the EPUB for Send to Kindle; AZW3 can be picked by hand.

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

[Unreleased]: https://github.com/linkermaxx/koma/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/linkermaxx/koma/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/linkermaxx/koma/releases/tag/v0.1.0
