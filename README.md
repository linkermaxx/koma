<p align="center"><img src="src-tauri/app-icon.png" width="112" alt=""></p>

<h1 align="center">Koma</h1>

<p align="center">
  <a href="https://github.com/linkermaxx/koma/actions/workflows/ci.yml"><img src="https://github.com/linkermaxx/koma/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/linkermaxx/koma/releases"><img src="https://img.shields.io/github/v/release/linkermaxx/koma?include_prereleases&label=version" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT"></a>
</p>

**Tes mangas, BD et webtoons, prêts pour ta liseuse.**
Kobo, Kindle, PocketBook, Tolino, Boox, Nook : une page tournée = une vraie page, les doubles pages bien gérées, le bon sens de lecture.

*[English below](#english).*

<p align="center"><img src="docs/screenshot.png" width="860" alt="Koma : trois tomes réunis en un livre, aperçu d'une double page sur une Kobo en paysage"></p>

## Ce que fait Koma

- **Entrées** : CBZ, CBR, ZIP, RAR, 7z, dossiers (un dossier par tome ou par chapitre) ou images en vrac.
- **Sorties** : KEPUB (Kobo), AZW3 (Kindle par câble), EPUB à mise en page fixe (Kindle via Send to Kindle, PocketBook, Tolino, Boox, Nook) ou CBZ.
- Images à la **résolution exacte** de ta liseuse (une trentaine de modèles, ou sur mesure).
- **Manga** (droite → gauche), **BD** (gauche → droite) ou **Webtoon** (bande verticale découpée écran par écran, entre les cases).
- **Doubles pages** : couper (portrait 1 page, paysage 2 pages), tourner, les deux, ou réduire.
- Rognage des marges, optimisation pour l'encre électronique, couleur pour les liseuses couleur.
- **Réunir plusieurs tomes** en un seul livre, avec sommaire.
- **Série, numéro de tome et auteur** devinés depuis le nom du fichier (« One Piece T01 », « Vol.3 »…) et modifiables, pour que la liseuse range les tomes ensemble ; **couverture** au choix (première page par défaut).
- **Découpage automatique** des gros livres (certaines liseuses plantent au-delà de 1 Go).
- Pause, arrêt, aperçu en direct sur un cadre de liseuse.
- Interface en français, anglais et espagnol.
- **Tout se passe sur ton ordinateur** : aucun fichier n'est envoyé nulle part.
- Version bureau : **envoi direct sur la liseuse branchée en USB** (Kobo, PocketBook, Tolino, Nook), liste des livres déjà dessus
  (avec suppression) et éjection, aussi sur Windows.

Koma est un convertisseur : il ne télécharge rien depuis Internet. À toi de l'utiliser avec des fichiers que tu as le droit de lire.

## Utiliser

**Sans rien installer** : ouvre [linkermaxx.github.io/koma](https://linkermaxx.github.io/koma/) dans Chrome, Edge, Firefox ou Safari.
Tout se passe dans ton navigateur, tes fichiers ne quittent pas ton ordinateur.

**Appli de bureau** (en plus : envoi direct sur la liseuse branchée en USB) : 
va dans [Releases](../../releases) et prends le fichier qui correspond à ton ordinateur :

| Système | Fichier |
|---|---|
| Mac Apple Silicon (M1, M2, M3…) | `Koma_x.y.z_aarch64.dmg` |
| Mac Intel | `Koma_x.y.z_x64.dmg` |
| Windows | `Koma_x.y.z_x64-setup.exe` |
| Linux | `.AppImage` ou `.deb` |

**Premier lancement sur Mac** : l'appli n'est pas (encore) signée par Apple, donc macOS la bloque.
Ouvre *Réglages Système > Confidentialité et sécurité*, descends et clique sur **Ouvrir quand même**.
Si macOS dit que l'appli est « endommagée », lance une fois dans le Terminal :

```bash
xattr -cr /Applications/Koma.app
```

**Windows** : si SmartScreen s'affiche, clique sur *Informations complémentaires > Exécuter quand même*.

## Mettre le livre sur ta liseuse

- **Kobo** : branche-la en USB, puis bouton *Envoyer sur la Kobo* dans Koma (ou copie le `.kepub.epub` à la main).
- **Kindle** : dans l'appli de bureau, Koma fait un fichier AZW3 ; branche ta Kindle en USB, puis bouton *Envoyer sur la Kindle* (le fichier va dans le dossier `documents`). Sur le site, Koma fait un EPUB à envoyer avec [Send to Kindle](https://www.amazon.com/sendtokindle) (les Kindle n'ouvrent pas les EPUB copiés par câble) ; tu peux aussi choisir le format AZW3 et le copier toi-même dans `documents`. Les fichiers AZW3 copiés par câble n'ont pas de couverture dans la bibliothèque de la Kindle (limite du firmware), mais s'ouvrent normalement.
- **PocketBook, Tolino, Nook** : branche-la en USB, puis *Envoyer sur la…*.
- **Boox** : copie le fichier dans le dossier `Books` et ouvre-le avec NeoReader.

## Développer

Le convertisseur entier est une page web sans étape de build (HTML, CSS et JavaScript simples) :

```
src/
  index.html        la page
  css/app.css       le style « verre »
  js/i18n.js        textes FR / EN / ES
  js/core.js        réglages, liste des liseuses, état
  js/input.js       lecture des archives et dossiers
  js/imaging.js     traitement des pages (rognage, doubles pages, webtoon, contraste)
  js/preview.js     aperçu sur le cadre de liseuse
  js/azw3.js        écriture AZW3 (KF8) pour Kindle, sans kindlegen
  js/book.js        fabrication EPUB / KEPUB / AZW3 / CBZ, découpage par taille
  js/convert.js     conversion, pause / arrêt, résultats
  js/desktop.js     fonctions en plus dans l'appli de bureau
  js/ui.js          interface
  vendor/           JSZip et libarchive.js
src-tauri/          appli de bureau (Tauri, Rust) : enregistrement, détection des liseuses, éjection
tests/              tests unitaires (Node) et test de bout en bout (Chrome sans fenêtre)
```

```bash
npm install
npm test              # tests unitaires
npm run test:browser  # conversions réelles dans Chrome (variable CHROME si Chrome n'est pas trouvé)
npm run format        # mise en forme (Prettier)
npm run dev           # lance l'appli de bureau (il faut Rust : https://rustup.rs)
npm run build         # crée l'installeur pour ton système
```

Sans Rust, sers simplement `src/` avec un petit serveur local, par exemple `python3 -m http.server -d src`.

Chaque push est vérifié par [CI](.github/workflows/ci.yml) (mise en forme, tests, Rust).
Les applis Mac, Windows et Linux sont construites par [Build](.github/workflows/build.yml) :
lancement manuel depuis l'onglet *Actions*, ou automatiquement avec un tag `v*` (brouillon de Release).

Envie d'aider ? Lis [CONTRIBUTING.md](CONTRIBUTING.md). Bibliothèques incluses : [JSZip](https://stuk.github.io/jszip/) (MIT)
et [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) (MIT).

---

## English

**Koma turns manga, comics and webtoons into books sized exactly for your e-reader** (Kobo, Kindle, PocketBook, Tolino, Boox, Nook).
It reads CBZ, CBR, ZIP, RAR, 7z, folders or images; writes KEPUB, AZW3 (Kindle), fixed-layout EPUB or CBZ; handles right-to-left manga,
double-page spreads, vertical webtoons, margin trimming, e-ink contrast, merging volumes and splitting large books.
Series, volume number and author are guessed from file names (editable) so e-readers shelve volumes together, and any page can be the cover.
Everything runs locally: no file is uploaded. The desktop app can send books straight to a USB-connected e-reader.
Everything runs locally: no file is uploaded. The desktop app can send books straight to a USB-connected e-reader, list and delete the books already on it, and eject it (macOS, Windows, Linux).

Use it online at [linkermaxx.github.io/koma](https://linkermaxx.github.io/koma/), or grab the desktop app for your system from [Releases](../../releases). On macOS the app is not notarised yet:
open *System Settings > Privacy & Security* and click **Open Anyway** (or run `xattr -cr /Applications/Koma.app`).
Kindles: the desktop app writes AZW3 and sends it over USB into the Kindle's `documents` folder; the web version writes an EPUB for [Send to Kindle](https://www.amazon.com/sendtokindle) (Kindles don't open EPUBs copied over USB), or AZW3 if you pick it.

Koma is a converter only and downloads nothing; use it with files you have the right to read.

Contributions welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). Licence: [MIT](LICENSE).
