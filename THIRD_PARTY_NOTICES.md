# Third-Party Notices

Hornet includes the third-party software, fonts, Hornet-generated artwork, and independently recreated UI artwork listed below. This file is a practical inventory for release preparation, not a complete legal audit and not legal advice. It does not replace the license files themselves.

Inclusion in this file is not a determination that an asset or dependency is cleared for public distribution. Known source provenance and identified license terms are recorded separately; neither automatically establishes redistribution permission. Several artwork and dependency items remain unresolved, as listed below and in [ASSET_INVENTORY.md](ASSET_INVENTORY.md).

The full license texts for the software and fonts listed below are stored in [`third_party/licenses/`](third_party/licenses/). The bundled MuseScore Basic SoundFont license is kept separately at [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>) and is not modified by this file. Hornet-specific code and contributions are intended to be distributed under the root MIT [LICENSE](LICENSE), which also preserves the upstream Signal copyright notice. That license does not relicense the third-party software, fonts, or assets listed here; their terms remain separate. This notice introduces no additional ownership claim.

## Distribution inclusion

The app build's `copy-license-notices.mjs` step copies this file, [ASSET_INVENTORY.md](ASSET_INVENTORY.md), [LICENSE](LICENSE), [`third_party/licenses/`](third_party/licenses/), a repository-relative copy of the [MS Basic license](<app/public/assets/soundfonts/MS Basic_License.md>), the [font-atlas generator](scripts/font-atlas/index.html), and its local [Roboto Mono Light font](scripts/font-atlas/RobotoMono-Light.ttf) into `app/dist/licenses/`. It also writes a `licenses/index.html` landing page. The browser production build exposes these files under `/licenses/`, and the root build copies them into `dist/`. The root Electron build pipeline copies the same renderer output into `electron/dist_renderer/licenses/`.

The copied files preserve the repository-relative layout used by the links in this file and `ASSET_INVENTORY.md`, so the internal link targets resolve within `licenses/`. The 51 MB `MS-Basic.sf3` is not copied into `licenses/`; the renderer's existing `assets/soundfonts/MS-Basic.sf3` is the single SoundFont copy. The MuseScore license is also served at `/assets/soundfonts/MS Basic_License.md`.

## Runtime software components

### SpessaSynth Core and SpessaSynth Lib

- **Versions:** `spessasynth_core` 4.4.12; `spessasynth_lib` 4.4.10
- **License:** Apache-2.0
- **Copyright:** Copyright © 2026 Spessasus (from the upstream README files)
- **Bundled/used locations:** `packages/player/src/SoundFont.ts`, `packages/player/src/SoundFontSynth.ts`, `packages/player/src/renderAudio.ts`, `packages/player/src/playerEventsToMidi.ts`; bundled into `app/dist/assets/main-*.js` and `app/dist/assets/spessasynth_processor.min-*.js`, and copied to the Electron renderer.
- **License text:** [Apache-2.0.txt](third_party/licenses/Apache-2.0.txt)
- **Attribution/redistribution:** Retain the Apache-2.0 license and applicable copyright notices. No `NOTICE` file was found in either installed package.
- **Project references:** <https://github.com/spessasus/spessasynth_core>, <https://github.com/spessasus/spessasynth_lib>

### stb-vorbis

- **Version:** 0.0.7
- **License:** Apache-2.0
- **Copyright/attribution:** Author metadata: Spessasus; the package README says the included `stb_vorbis.c` retains its original public-domain or MIT license. The embedded `stb_vorbis.c` notice names Copyright (c) 2017 Sean Barrett.
- **Bundled/used locations:** Transitive dependency of `spessasynth_core`; present in the production bundle (`main-*.js` source map includes `node_modules/stb-vorbis/dist/index.js`).
- **License texts:** [Apache-2.0.txt](third_party/licenses/Apache-2.0.txt) for the package and [stb-vorbis-stb_vorbis-LICENSE.txt](third_party/licenses/stb-vorbis-stb_vorbis-LICENSE.txt) for the embedded `stb_vorbis.c` dual license.
- **Project reference:** <https://github.com/spessasus/stb-vorbis>

### react-helmet-async

- **Version:** 2.0.5
- **License:** Apache-2.0
- **Copyright:** Copyright © 2018 Scott Taylor (stated in the upstream README)
- **Bundled/used locations:** `app/src/components/App/App.tsx`, `app/src/components/Head/Head.tsx`; bundled into `main-*.js`.
- **License text:** [Apache-2.0.txt](third_party/licenses/Apache-2.0.txt)
- **Attribution/redistribution:** Retain the Apache-2.0 license and copyright notice. No `NOTICE` file was found in the installed package.
- **Project reference:** <https://github.com/staylor/react-helmet-async>

### @breezystack/lamejs

- **Version:** 1.2.7
- **License:** LGPL-3.0 (as declared by the installed package)
- **Copyright/attribution:** Package author metadata names Alex Zhukov. The package identifies itself as a fork of `zhuker/lamejs` and its included LAME notice asks users to acknowledge LAME and provide a link to `lame.sourceforge.net`.
- **Bundled/used locations:** `app/src/features/export/lib/encodeAudio.ts`; bundled into `app/dist/assets/main-*.js` (MP3 encoding).
- **License texts:** [lamejs-LICENSE.txt](third_party/licenses/lamejs-LICENSE.txt), [LGPL-3.0.txt](third_party/licenses/LGPL-3.0.txt), and the incorporated [GPL-3.0.txt](third_party/licenses/GPL-3.0.txt).
- **Distribution model:** `encodeAudio.ts` statically imports `Mp3Encoder` from the package. Vite therefore incorporates the package's `dist/lamejs.js` into the browser and Electron renderer `main-*.js` bundle; it is not distributed as a separate module. The browser production build ships a source map whose `sourcesContent` includes the installed `dist/lamejs.js`; the Electron renderer build does not ship a source map.
- **Source availability:** The installed npm package contains `dist/lamejs.js`, `dist/lamejs.iife.js`, a README, declarations, a license/notice, and documentation images, but no original `src/` tree. The upstream repository is <https://github.com/shijinyu/lamejs> (a fork of <https://github.com/zhuker/lamejs>); LAME attribution is requested at <https://lame.sourceforge.net/>. Hornet's current distribution includes this notice and the license texts but not a LAMEjs source tree or a separate source offer.
- **Special obligations:** This component requires LGPL compliance, including the applicable license notices and source-availability/relinking considerations for the distributed library. Because it is compiled into the application bundle, release packaging and legal review must confirm how source access and relinking obligations are met. Inclusion of the license texts and a source map does not, by itself, establish compliance; do not treat this notice as a substitute for that review.

### mdi-react

- **Version:** 9.4.0
- **License:** MIT and SIL Open Font License 1.1 (as declared in the installed package and its LICENSE file)
- **Copyright/attribution:** Copyright © 2016-2019 Levin Rickert; Material Design Icons copyright/attribution is included in the package LICENSE (Google, Austin Andrews).
- **Bundled/used locations:** imported throughout `app/src/components/` and feature components; bundled icon components in `main-*.js`.
- **License text:** [mdi-react-LICENSE.txt](third_party/licenses/mdi-react-LICENSE.txt) (contains the complete MIT and OFL-1.1 notices from the package)
- **Project reference:** <https://github.com/levrik/mdi-react>

### Workbox

- **Version:** 7.4.0
- **License:** MIT
- **Copyright:** Copyright 2018 Google LLC
- **Bundled/used locations:** `app/generate-service-worker.mjs` uses the development dependency `workbox-build` 7.4.0 to generate `app/dist/service-worker.js` and `app/dist/workbox-*.js`; the generated Workbox runtime is also copied into the Electron renderer.
- **License text:** [workbox-LICENSE.txt](third_party/licenses/workbox-LICENSE.txt)
- **Build vs runtime:** `workbox-build` is development-only, but the generated service-worker output is shipped and requires this notice.
- **Project reference:** <https://github.com/GoogleChrome/workbox>

### MuseScore Basic SoundFont

- **Version:** 0.2 (embedded metadata calls it `MuseScore_General_HQ v0.2`; official files call it MS Basic 0.2)
- **License:** MIT
- **Copyright/attribution:** Frank Wen, Michael Cowgill, S. Christian Collins, Ethan Winer, and Michael Schorsch; see the license file for the required acknowledgements.
- **Bundled locations:** `app/public/assets/soundfonts/MS-Basic.sf3`; copied into the browser and Electron renderer builds. Used as the default instrument and metronome SoundFont.
- **License text:** [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>) (official upstream license and acknowledgements, preserved verbatim).
- **Original source:** MuseScore repository `share/sound/MS Basic.sf3`; the local file is byte-identical to release `v4.7.8`.

## Fonts and generated font asset

### Inter

- **Version:** not pinned; loaded by font family from Google Fonts
- **License:** SIL Open Font License 1.1
- **Copyright:** Copyright 2020 The Inter Project Authors (<https://github.com/rsms/inter>)
- **Used locations:** `app/edit.html` and `app/public/edit.html` load Google Fonts CSS; no local font file is bundled.
- **License text:** [inter-OFL.txt](third_party/licenses/inter-OFL.txt)

### Roboto Mono

- **Version:** Google Fonts family not pinned for the app HTML; the atlas generator uses Roboto Mono Light font version 3.001
- **License:** SIL Open Font License 1.1
- **Copyright:** Copyright 2015 The Roboto Mono Project Authors (<https://github.com/googlefonts/robotomono>)
- **Used locations:** the same HTML font links; the generator also uses the bundled local [RobotoMono-Light.ttf](scripts/font-atlas/RobotoMono-Light.ttf).
- **License text:** [roboto-mono-OFL.txt](third_party/licenses/roboto-mono-OFL.txt)

### font-atlas.png

- **Bundled location:** `app/src/assets/font-atlas.png`, used for piano-roll note labels.
- **Generator:** [scripts/font-atlas/index.html](scripts/font-atlas/index.html) now defaults to 64 px and 16 columns and uses local Roboto Mono Light 3.001. Its documented output is 3072x512.
- **Provenance:** regenerated for Hornet in Phase 5.5B from Roboto Mono Light 3.001 under SIL OFL 1.1. It preserves the 16-column by 8-row layout and the MIDI note 0–127 mapping to note names C-1 through G9. The former Signal copy is superseded and its unrecorded original generation parameters are not relied upon.
- **License treatment:** the bitmap is generated from the OFL-licensed font; the Roboto Mono OFL-1.1 notice above applies to the font and to the generated atlas to the extent it is a derivative. The font file and license text are included with the source and licenses bundle.

## Artwork provenance

### Original Hornet-generated artwork

The category-A Signal branding images (favicon, PWA icons, Electron icons, branded AppX images, and the two unused Signal logo files) were replaced or removed as part of the Hornet branding replacement. The brand artwork uses the supplied Hornet icon set. The tracked repository source master is `app/src/images/hornet-icon.png`: 1024×1024 RGBA, transparent background, primary colors `#EF433A` and `#FFCE86`. The icon was developed through a local ComfyUI workflow outside this repository; the final master is a vector redraw derived from the silhouette and palette of a ComfyUI-generated intermediate. The local design notes identify the Needolin from Hollow Knight: Silksong as the visual inspiration.

A 2026-12-26 check identified the generation checkpoint from local records as `rinFlanimeIllustrious_v50.safetensors` (SHA-256 `E1E2890EF5469C227FDA31A289E336C9338A54FF4F8D751CF98B2FA3C7244FB3`), matching CivitAI model 1544647 v5.0, [RIN Flanime Illustrious - High-Quality Flat Anime](https://civitai.com/models/1544647), by Rin_x0. The local model has no license or sidecar metadata. The CivitAI API reports permission flags `allowCommercialUse: ["Image","RentCivit"]`, `allowDerivatives: true`, `allowNoCredit: true`, and `allowDifferentLicense: false`, but no conventional license text. The exact model license terms and whether they permit MIT redistribution of the vectorized icon remain unresolved.

The project owner has selected MIT for Hornet-specific project content, including this icon. No individual authorship statement, affiliation, endorsement, or permission from the Hollow Knight rights holders is recorded in this repository. A 2026-12-26 visual comparison against publicly available Needolin ability/gameplay references found no recognizable Hornet mask, Hollow Knight logo, Needolin loop/silk structure, or distinctive game UI; the overlap is limited to the general idea of a needle-shaped string instrument. This is an engineering review, not a legal clearance.

### Replaced Signal-inherited visual assets

Phase 5.5B replaced the five UI SVGs, the pencil cursor, and the note-label font atlas with independently recreated assets. The new SVGs and cursor are original vector drawings made for Hornet; the font atlas is newly generated from the bundled OFL Roboto Mono Light. The replacements do not reuse the former Signal files' path data or raster bytes. No Signal-inherited visual asset remains in the current source tree; the superseded copies are retained only in local backup and are not distributed. See [ASSET_INVENTORY.md](ASSET_INVENTORY.md) for the per-asset record.

## Other dependencies and scope

The direct runtime dependency manifests were inspected for this pass. Apart from the components listed above, the remaining direct runtime dependencies declare MIT licenses; their package-level license notices remain authoritative. Those additional package-level license files are not reproduced in this repository in this pass. `workbox-build` is development-only, while its generated runtime output is shipped and covered above.

This file does not enumerate every transitive npm package, and no generated complete dependency license bundle is included in this pass. For independent binary distribution, a complete transitive dependency notice bundle and Electron/Chromium/Node notices must still be generated and reviewed.

## Local-only assets

The retained local `A320U.sf2`, `A320U_drums.sf2`, and `A320U-license.txt` under `electron/assets/soundfonts/` are not used by the current runtime and are excluded from Electron packaging. Their GPL version ambiguity and source/license obligations remain unresolved; they are not covered by the distribution notices for bundled components. See [ASSET_INVENTORY.md](ASSET_INVENTORY.md).

## License text files

- [LICENSE](LICENSE) — Hornet-specific code and contributions under MIT, with the upstream Signal copyright and MIT notice retained.
- [Apache-2.0.txt](third_party/licenses/Apache-2.0.txt) — SpessaSynth Core/Lib, stb-vorbis, react-helmet-async.
- [stb-vorbis-stb_vorbis-LICENSE.txt](third_party/licenses/stb-vorbis-stb_vorbis-LICENSE.txt) — embedded `stb_vorbis.c` MIT/public-domain notice.
- [LGPL-3.0.txt](third_party/licenses/LGPL-3.0.txt) — GNU LGPL 3.0 text for `@breezystack/lamejs`.
- [GPL-3.0.txt](third_party/licenses/GPL-3.0.txt) — GPL 3.0 text incorporated by LGPL-3.0.
- [lamejs-LICENSE.txt](third_party/licenses/lamejs-LICENSE.txt) — the installed `@breezystack/lamejs` package notice.
- [mdi-react-LICENSE.txt](third_party/licenses/mdi-react-LICENSE.txt) — complete MIT and OFL-1.1 notices from the installed package.
- [workbox-LICENSE.txt](third_party/licenses/workbox-LICENSE.txt) — installed Workbox MIT notice.
- [inter-OFL.txt](third_party/licenses/inter-OFL.txt) — Inter OFL-1.1 text and copyright line.
- [roboto-mono-OFL.txt](third_party/licenses/roboto-mono-OFL.txt) — Roboto Mono OFL-1.1 text and copyright line.
- [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>) — MuseScore Basic 0.2 MIT license and acknowledgements.

## Unresolved questions

1. The Hornet icon's generation checkpoint was identified from local records, but its license terms and the individual authorship/ownership record remain unresolved; the CivitAI permission flags are not a conventional license. No affiliation, endorsement, or permission from the Hollow Knight: Silksong rights holders is documented. The visual comparison found no recognizable protected character or distinctive Needolin artwork, but this is not a final legal clearance.
2. LGPL compliance for the bundled `@breezystack/lamejs` library, including source availability and relinking considerations, needs release-packaging/legal review.
3. A complete transitive npm dependency license bundle, Electron/Chromium/Node notices, and the Python/PyInstaller notices for packaged Host Core binaries remain outside the scope of this notice bundle and are not yet included. The central notice bundle and generated index are now copied into browser and Electron renderer builds. The Host Core's own licensing record is in its companion repository.
4. The original A320U GPL version/source obligations remain ambiguous for the retained local files; they must not be distributed without a separate decision.
