<p align="center"><img src="app-icon.png" width="128" alt=""></p>

# Koma

**Tes mangas, BD et webtoons, prêts pour ta liseuse.**
Kobo, Kindle, PocketBook, Tolino, Boox, Nook : une page tournée = une vraie page, les doubles pages bien gérées, le bon sens de lecture.

*English below.*

## Ce que fait Koma

- **Entrées** : CBZ, CBR, ZIP, RAR, 7z, dossiers (un dossier par tome ou par chapitre) ou images en vrac.
- **Sorties** : KEPUB (Kobo), EPUB à mise en page fixe (Kindle via Send to Kindle, PocketBook, Tolino, Boox, Nook) ou CBZ.
- Images à la **résolution exacte** de ta liseuse (une trentaine de modèles, ou sur mesure).
- **Manga** (droite → gauche), **BD** (gauche → droite) ou **Webtoon** (bande verticale découpée écran par écran, entre les cases).
- **Doubles pages** : couper (portrait 1 page, paysage 2 pages), tourner, les deux, ou réduire.
- Rognage des marges, optimisation pour l'encre électronique, couleur pour les liseuses couleur.
- **Réunir plusieurs tomes** en un seul livre, avec sommaire.
- **Découpage automatique** des gros livres (certaines liseuses plantent au-delà de 1 Go).
- Pause, arrêt, aperçu en direct sur un cadre de liseuse.
- Interface en français, anglais et espagnol.
- **Tout se passe sur ton ordinateur** : aucun fichier n'est envoyé nulle part.
- Version bureau : **envoi direct sur la liseuse branchée en USB** (Kobo, PocketBook, Tolino, Nook) et éjection.

Koma est un convertisseur : il ne télécharge rien depuis Internet. À toi de l'utiliser avec des fichiers que tu as le droit de lire.

## Installer

Va dans [Releases](../../releases) et prends le fichier qui correspond à ton ordinateur :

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
- **Kindle** : les Kindle n'ouvrent pas les EPUB copiés par câble. Envoie l'EPUB avec [Send to Kindle](https://www.amazon.com/sendtokindle).
- **PocketBook, Tolino, Nook** : branche-la en USB, puis *Envoyer sur la…*.
- **Boox** : copie le fichier dans le dossier `Books` et ouvre-le avec NeoReader.

## Développer

Le convertisseur entier est la page web `src/index.html` (HTML + JavaScript, sans étape de build).
`src-tauri/` l'emballe en appli de bureau avec [Tauri](https://tauri.app) et ajoute l'enregistrement de fichiers,
la détection des liseuses et l'éjection (`src-tauri/src/lib.rs`).

```bash
npm install
npm run dev     # lance l'appli (il faut Rust : https://rustup.rs)
npm run build   # crée l'installeur pour ton système
```

Sans Rust, ouvre simplement `src/index.html` via un petit serveur local, par exemple `python3 -m http.server -d src`.

Les applis Mac, Windows et Linux sont construites par GitHub Actions (`.github/workflows/build.yml`) :
lancement manuel depuis l'onglet *Actions*, ou automatiquement en publiant un tag `v*` (brouillon de Release).

Bibliothèques incluses : [JSZip](https://stuk.github.io/jszip/) (MIT) et [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) (MIT), dans `src/vendor/`.

---

## English

**Koma turns manga, comics and webtoons into books sized exactly for your e-reader** (Kobo, Kindle, PocketBook, Tolino, Boox, Nook).
It reads CBZ, CBR, ZIP, RAR, 7z, folders or images; writes KEPUB, fixed-layout EPUB or CBZ; handles right-to-left manga,
double-page spreads, vertical webtoons, margin trimming, e-ink contrast, merging volumes and splitting large books.
Everything runs locally: no file is uploaded. The desktop app can send books straight to a USB-connected e-reader.

Grab the installer for your system from [Releases](../../releases). On macOS the app is not notarised yet:
open *System Settings > Privacy & Security* and click **Open Anyway** (or run `xattr -cr /Applications/Koma.app`).
Kindles don't open EPUBs copied over USB: use [Send to Kindle](https://www.amazon.com/sendtokindle).

Koma is a converter only and downloads nothing; use it with files you have the right to read.

Licence: [MIT](LICENSE).
