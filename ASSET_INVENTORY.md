# Hornet Asset and License Inventory

> Working engineering inventory for public-release preparation. This is not legal advice. "Unknown" means no evidence was found in the repository; "MIT" or "GPL" in this document records the evidence cited, not a legal conclusion that the asset is safe to redistribute. Hornet branding images were replaced on 2026-12-26 and platform branding colors were aligned to the Hornet palette. In Phase 5.5B the five former Signal UI SVGs, the pencil cursor, and the note-label font atlas were replaced with independently recreated assets; no Signal-inherited visual asset remains in the current source tree. The current SoundFont runtime, bundled asset, and license reference are described below.

Third-party software and font notices, with links to full license texts, are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Artwork provenance summary

Source provenance and redistribution permission are separate questions. Knowing where a file came from does not establish that it may be redistributed, and generic or functional appearance is not permission. The four categories below distinguish origin/source classes; the fourth is a clearance status that can apply to items in the other three classes.

| Category | Current scope | Established | Not established |
| --- | --- | --- | --- |
| 1. Original Hornet-generated or independently recreated artwork | The Hornet icon master and its favicon, PWA, Electron, and AppX derivatives; the five UI SVGs, pencil cursor, and font atlas replaced in Phase 5.5B | Tracked source files, dimensions, palette, local ComfyUI/Needolin-reference history and generation-model evidence for the icon, and the Phase 5.5B asset-generation records below | Individual authorship/ownership, generation-model license terms, affiliation or endorsement, and final legal clearance for the icon |
| 2. Assets inherited from Signal | None remain in the current source tree; the seven former files were replaced in Phase 5.5B | Replacement provenance recorded below | Historical per-asset permission questions do not apply to the current tree; no Signal-inherited visual asset remains |
| 3. Third-party assets with identified licenses | MuseScore Basic 0.2 (MIT), Roboto Mono Light 3.001 (OFL 1.1) for atlas generation, and the third-party software listed in sections 1, 3, and 4 | Identified license records and available upstream/package license texts | Complete compliance for every component, including full transitive, source, and Electron/Chromium notice coverage |
| 4. Provenance or redistribution permission unresolved | Hornet icon generation-model license terms and final legal clearance; retained A320U GPL files; remaining third-party notice work | The open questions are recorded here and in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [KNOWN_ISSUES.md](KNOWN_ISSUES.md) | These items are not cleared for public distribution. Do not treat repository inclusion, known provenance, or generic appearance as permission |

## 1. SoundFonts

### Runtime loading (verified against the production bundle)

- `packages/core/src/repositories/SoundFontRepository.ts` is now the single authoritative repository implementation. The stale compiled `SoundFontRepository.js`, `.js.map`, and `.d.ts` files were removed; Vite resolves the TypeScript module in development and production.
- The browser default instrument is `/assets/soundfonts/MS-Basic.sf3`, bundled from `app/public`. In a packaged Electron build the renderer loads that same bundled renderer copy from `./dist_renderer/assets/soundfonts/MS-Basic.sf3` through the existing IPC file reader. In Electron development the file is served by the local Vite server. No Signal CDN URL is used.
- The metronome uses the same default MuseScore Basic SoundFont, not the user-selected instrument SoundFont. The existing metronome events use channel 9 notes 76 and 77, which map to the Standard drum kit's High Woodblock and Low Woodblock presets. Metronome initialization is async and is caught/logged; its failure no longer produces an unhandled rejection and does not block editor initialization.
- The default instrument load remains background work. A failure is logged and the editor remains usable, while playback requires a selected SoundFont. The Settings > SoundFont UI still supports user-provided files, and a saved user selection takes precedence over the default.
- The verified `MS-Basic.sf3` is no longer ignored; A320U SoundFont binaries remain local and ignored. The A320U files and `A320U-license.txt` are retained, but they are not runtime dependencies and are excluded from Electron packaging.

| File | Repository / bundle state | Current use | Can Hornet work without it? |
| --- | --- | --- | --- |
| `MS-Basic.sf3` | `app/public/assets/soundfonts/MS-Basic.sf3`; bundled | Browser/Electron default instrument and metronome | The app's default instrument and metronome need it; a user-provided instrument can override the default instrument, and a missing metronome asset is caught without blocking editor initialization. |
| `A320U.sf2` | `electron/assets/soundfonts/A320U.sf2`; local only, ignored, excluded from Electron packaging | Not used at runtime | Yes. Retained locally only. |
| `A320U_drums.sf2` | `electron/assets/soundfonts/A320U_drums.sf2`; local only, ignored, excluded from Electron packaging | Not used at runtime | Yes. Retained locally only. |

### License evidence

- **A320U SoundFonts:** `electron/assets/soundfonts/A320U-license.txt` (tracked) says "Copyright 2005 by Milton Paredes" and "Released under GNU GPL v2, see /usr/share/soundfonts/COPYING". The embedded metadata says the software parts are under GNU GPL and includes the GPL boilerplate wording "either version 2 of the License, or (at your option) any later version". Debian's Denemo copyright records `soundfonts/A320U.sf2` as GPL-2 with the same Milton Paredes copyright. The v2-only versus v2-or-later wording is therefore inconsistent; either reading is copyleft. The full GPL text and source offer are not present in this repository.
- **`MS-Basic.sf3`:** byte-identical to MuseScore's official `MS Basic.sf3` in the current `musescore/MuseScore` `main` branch and release `v4.7.8` (Git blob SHA-1 `5be56b2fafa5eee347256cbe0d2fbfacd01702b6`; local SHA-256 `5EA2375E8BD7D8E71DEF1036978C1621E85B66934169B6A2744B27B9B3C2D99C`). The upstream readme and license identify it as MuseScore General 0.2 / MS Basic 0.2; embedded metadata still says `MuseScore_General_HQ v0.2` in the official file as well. Its MIT license and acknowledgements are now included at [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>) (byte-identical to MuseScore release `v4.7.8`). The full MIT text and attribution are preserved there; no invented ownership claims are added.
- **`A320U-license.txt`**: retained and tracked, but it is only a short notice and points to a system `COPYING` file that is not part of the repository. The A320U GPL version ambiguity remains unresolved; keep those files out of public distributions unless the project resolves GPL compliance.

### Current state and remaining SoundFont decision

- Hornet now bundles the verified MIT-licensed MuseScore Basic 0.2 asset and uses it for the default instrument and metronome. Signal CDN SoundFont references have been removed from the app.
- A320U's local files are retained untouched, but they are no longer runtime dependencies. They remain excluded from Electron packaging. A separate decision is still required before any A320U files are redistributed, because the GPL-2-only versus GPL-2.0-or-later ambiguity and complete source/license obligations are unresolved.

## 2. Artwork and branding assets

### Original Hornet-generated artwork

On 2026-12-26, the category-A Signal branding images were replaced using a separately supplied refined Hornet icon set. The tracked repository master is `app/src/images/hornet-icon.png`; it matches the supplied local 1024×1024 export byte-for-byte. The master is 1024×1024 RGBA with a transparent background; its primary flat colors are `#EF433A` (coral red) and `#FFCE86` (warm apricot), with anti-aliased edge pixels. The supplied set also contained a Windows ICO (16/24/32/48/64/128/256), a multi-resolution macOS ICNS, and 16/32/48 favicon outputs.

The icon was developed through a local ComfyUI workflow outside this repository. The final master is a vector redraw derived from the silhouette and palette of a ComfyUI-generated intermediate; the local workflow, prompt, raw generations, generation history, and design workspace are not part of this repository or its release artifacts. The local design notes identify the Needolin from Hollow Knight: Silksong as the visual inspiration.

A provenance check on 2026-12-26 identified the generation model from local design records and workflow metadata: `rinFlanimeIllustrious_v50.safetensors`, SHA-256 `E1E2890EF5469C227FDA31A289E336C9338A54FF4F8D751CF98B2FA3C7244FB3`. Its safetensors header records a merge of `flaBase_v50` and `flanime_v50.fp16` and contains no license field. The file's hash and size match CivitAI model 1544647 v5.0, "RIN Flanime Illustrious - High-Quality Flat Anime" by Rin_x0 (base Illustrious, published 2026-08-24). The local img2img workflow records the same checkpoint, and the final master is redrawn as vectors from the intermediate output rather than distributed as the raster generation.

The CivitAI model API (retrieved 2026-12-26) reports `allowCommercialUse: ["Image","RentCivit"]`, `allowDerivatives: true`, `allowNoCredit: true`, and `allowDifferentLicense: false`, but exposes no conventional license text or model-level license field; no license or sidecar metadata is stored with the local model. No license records for the two merge components or the complete upstream model-license chain were found in the local records. The exact license terms and whether they permit MIT redistribution of the vectorized icon remain unresolved. No standard-license permission is asserted from the model record.

A 2026-12-26 visual comparison against publicly available Needolin ability and gameplay references found no recognizable Hornet mask, Hollow Knight logo, Needolin loop/silk structure, or distinctive game UI in the Hornet icon. The overlap is limited to the general concept of a needle-shaped string instrument. This is an engineering visual review, not a legal clearance, and it does not establish affiliation, endorsement, or permission from the Hollow Knight rights holders.

The project owner has selected MIT for Hornet-specific project content, including this icon. No individual authorship statement, model license text, affiliation, endorsement, or permission from the Hollow Knight rights holders is recorded in this repository.

Disposition: retain the current abstract Hornet icon. The visual review identified no recognizable protected third-party artwork or character design; the outstanding items are confirmation of the generation model's license terms and the individual authorship/ownership record, plus final legal review. This is not a determination of legal clearance.

| Target | Current Hornet asset | Derivation / notes |
| --- | --- | --- |
| Web favicon | `app/public/favicon.svg` | 509×509 monochrome Hornet silhouette embedded as a PNG data URI; black in light mode and inverted white in dark mode. |
| PWA icons | `app/public/icon-192x192.png`, `icon-256x256.png`, `icon-384x384.png`, `icon-512x512.png`, `icon-maskable.png` | Generated from the Hornet master; 256 comes from the supplied 256px export; maskable uses the 1024px master. The 512px file is also the Electron `icon.png`. |
| Electron icons | `electron/icons/icon.ico`, `icon.icns`, `icon.png`, `icon@2x.png`, `electron/src/icons/Icon-macOS.png` | ICO/ICNS copied from the supplied Windows/macOS packages; 512px PNG generated; 1024px files use the master. |
| Windows AppX (color) | 30 files under `electron/appx_assets/`: LargeTile, SmallTile, SplashScreen, Square150x150Logo, StoreLogo, Wide310x150Logo | Regenerated from the Hornet master with transparent backgrounds; Splash/Wide variants keep the centered-square geometry. |
| Windows AppX (monochrome) | 20 files under `electron/appx_assets/` in the Square44x44Logo family | Black silhouette for unqualified/default and `altform-lightunplated` variants; white silhouette for `altform-unplated` variants. |
| Removed unused Signal logos | `app/src/images/logo-circle.svg`, `app/src/images/logo-white.svg` | No current code or manifest references; removed with the branding replacement. |

The platform branding colors aligned in Phase 4.6 are: PWA `theme_color` `#EF433A`, PWA `background_color` `#242124`, the `theme-color` meta tags in both HTML entry points `#EF433A`, and AppX `BackgroundColor` `#242124` for both `uap:VisualElements` and `uap:SplashScreen`. The colored icons retain transparent backgrounds. The in-app light/dark theme colors in `app/src/theme/Theme.ts` were not changed.

Phase 4.7 removed three previously catalogued unused files (`app/src/images/piano.svg`, `electron/appx_assets/LockScreenLogo.scale-200.png`, and `electron/appx_assets/StoreLogo.backup.png`) after verifying that source code, Vite/Electron Forge configuration, the AppX manifest template, and packaging scripts had no named references to them. The remaining UI icons, cursor, and font atlas were later replaced in Phase 5.5B.

### Phase 5.5B replacement of formerly Signal-inherited assets

On 2026-12-26, the five UI SVGs, the pencil cursor, and the note-label font atlas were replaced. The replacement files do not reuse the Signal copies' path data or raster bytes.

| Replacement asset | Provenance | Current use |
| --- | --- | --- |
| `app/src/images/icons/arrange.svg`, `pencil.svg`, `piano.svg`, `selection.svg`, `tempo.svg` | New vector drawings created for Hornet in Phase 5.5B from the existing functional specifications; original 128×128 viewBoxes retained | Navigation and toolbar icons |
| `app/public/cursor-pencil.svg` | New vector cursor drawing created for Hornet in Phase 5.5B; 20×20 display and 24×24 viewBox retained | Pencil cursor in control/tempo canvases |
| `app/src/assets/font-atlas.png` | Regenerated in Phase 5.5B at 3072×512 with the repository generator using local Roboto Mono Light 3.001 (SIL OFL 1.1), 64 px, weight 300, 16 columns; glyph mapping C-1–G9 retained | Note-label texture |

The superseded Signal copies are retained only outside the current source tree (in the local backup) and are not part of the project. No Signal-inherited visual asset remains in the current source tree.

`electron/appx_assets` contains 50 PNGs, all Hornet-branded assets. The AppX manifest template references the base asset names (`StoreLogo.png`, `Square150x150Logo.png`, `Square44x44Logo.png`, `Wide310x150Logo.png`, `SmallTile.png`, `LargeTile.png`, `SplashScreen.png`), with PRI selecting the scale/target variants. The `electron/icons` and `electron/appx_assets` folders are packaging-only.

## 3. Other images, fonts, and notices

| Asset | Use | Source/license evidence |
| --- | --- | --- |
| `app/src/assets/font-atlas.png` | Piano-roll note label texture, loaded by `NoteLabels.tsx` | Regenerated in Phase 5.5B with the repository generator at 64 px, weight 300, 16 columns: 3072×512, 128 cells mapping MIDI notes 0–127 to C-1–G9. The generator now loads the bundled local Roboto Mono Light 3.001 (SIL OFL 1.1). The previous Signal copy is superseded and its unrecorded original generation settings are no longer relied upon. |
| `Inter` web font | UI text via `fonts.googleapis.com` links in `app/edit.html` and `app/public/edit.html` | Google Fonts identifies Inter as SIL Open Font License 1.1. No Inter font file is stored; the OFL text is at `third_party/licenses/inter-OFL.txt`. |
| `Roboto Mono` web font | Monospace UI text via Google Fonts links; font-atlas generator | Google Fonts identifies Roboto Mono as SIL Open Font License 1.1. The app loads it externally; the generator uses the bundled local `scripts/font-atlas/RobotoMono-Light.ttf` (font version 3.001) with the OFL text at `third_party/licenses/roboto-mono-OFL.txt`. |
| `app/src/images/icons/*.svg` and `app/public/cursor-pencil.svg` | Application UI glyphs/cursor | New vector drawings created for Hornet in Phase 5.5B; no Signal source files or path data are relied upon. |
| Third-party font file in the repository | `scripts/font-atlas/RobotoMono-Light.ttf` | Roboto Mono Light 3.001 from Google Fonts, SIL OFL 1.1; used only by the font-atlas generator. License text: `third_party/licenses/roboto-mono-OFL.txt`. |

The repository currently contains these license/notice files: `LICENSE` (MIT; upstream Signal `Copyright (c) 2016 ryohey` and Hornet contributors), `electron/assets/soundfonts/A320U-license.txt`, [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), and the license texts under [`third_party/licenses/`](third_party/licenses/). Builds copy the notices, inventory, and license texts into `licenses/` under the browser and Electron renderer outputs (including a generated `licenses/index.html`). The Hornet icon remains the one artwork item with an unresolved generation-model license question; no separate permission from the Hollow Knight rights holders is claimed.

## 4. Third-party libraries with bundled assets or notable licenses

This is a targeted review, not an exhaustive dependency-license audit. Package metadata in `node_modules` was consulted for the licenses below; the centralized notices and full license text references are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

| Component | Version | Declared license | Bundled/runtime relevance |
| --- | --- | --- | --- |
| `spessasynth_core` | 4.4.12 | Apache-2.0 | Synthesizer dependency; build output includes `spessasynth_processor.min-*.js`. Apache-2.0 license/notice obligations need to be satisfied in distributions. |
| `spessasynth_lib` | 4.4.10 | Apache-2.0 | Synthesizer library dependency. |
| `stb-vorbis` | 0.0.7 | Apache-2.0 | Transitive synthesizer dependency; its JS/WASM code is included in the production bundle. |
| `react-helmet-async` | 2.0.5 | Apache-2.0 | Document head management; bundled into the app. |
| `@breezystack/lamejs` | 1.2.7 | LGPL-3.0 | MP3 encoding code statically imported into the app; bundled into the browser and Electron renderer `main-*.js`. The package includes an LGPL notice and LAME acknowledgment guidance; the license texts are copied into built `licenses/`, but source/relinking obligations need review. |
| `mdi-react` | 9.4.0 | `(MIT AND OFL-1.1)` | Bundles Material Design Icons SVG paths; the package includes MIT and SIL OFL 1.1 notices in its license file. |
| `workbox-build` | 7.4.0 | MIT | Development dependency that generates the service worker; the generated Workbox 7.4.0 runtime is shipped, so its MIT notice belongs in the distribution. |
| `@ryohey/react-svg-spinners` | 0.3.2 | MIT | Spinner icon dependency. |

The remaining inspected direct runtime dependencies declare MIT licenses; their package-level license texts remain authoritative. Electron itself embeds Chromium and Node.js; the repository does not contain a consolidated Electron/Chromium notice bundle. A complete transitive dependency notice bundle and Electron notice inventory remain required for packaged public binaries.

## 5. Source-code licensing and package metadata

- The root `LICENSE` retains the upstream Signal MIT license with `Copyright (c) 2016 ryohey` and adds `Copyright (c) 2026 Hornet contributors` for Hornet-specific code and contributions. The project owner has selected MIT for Hornet-specific code and contributions. No individual legal maintainer, publisher, domain, or copyright holder is invented here; the license uses the same project-level attribution as the root, app, and Electron package metadata.
- Root `package.json`, `app/package.json`, `electron/package.json`, and all current workspace packages declare MIT. `electron/scripts/generate-ico` remains ISC and `generate-appx-manifest` is MIT.
- Package authors vary: some inherited Signal packages retain `ryohey`, some have no author field, and the root/app/electron packages use `Hornet contributors`.
- The centralized [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and selected license texts are present. The complete transitive dependency and Electron notice bundle, the Hornet icon's generation-model license question, and LAMEjs obligations still require release review. Contributions are intended to be distributed under MIT; no separate contributor license agreement is added in this phase.
- `electron/scripts/generate-icns.sh` contains a reference to a gist (`yoannmoinet`) but no explicit license file; its provenance/license should be confirmed as part of the release review.

## 6. Evidence sources consulted

- MuseScore General HQ 0.2 license in Debian source: <https://sources.debian.org/src/musescore-general-soundfont/0.2-3/MuseScore_General_HQ_License.md/>
- Debian copyright for MuseScore General 0.2.1: <https://sources.debian.org/src/musescore-general-soundfont/0.2.1-1/debian/copyright>
- MuseScore Basic 0.2 asset and license in the current official repository: <https://github.com/musescore/MuseScore/tree/main/share/sound> (the bundled file matches release `v4.7.8`).
- Debian/Ubuntu Denemo copyright for A320U: <https://launchpad.net/ubuntu/plucky/+source/denemo/+copyright>
- MuseScore Basic 0.2 license text: <https://build.sailfishos.org/package/view_file/sailfishos:chum:testing/musescore-soundfont/MS_Basic_License.md?rev=e2bf94dca2af8e6d2382a6d8a34a4322>
- Google Fonts license pages for Inter and Roboto Mono: <https://fonts.google.com/specimen/Inter/license>, <https://fonts.google.com/specimen/Roboto+Mono/license>
- Roboto Mono Light 3.001 source for the regenerated atlas: Google Fonts (OFL 1.1); bundled generator input [RobotoMono-Light.ttf](scripts/font-atlas/RobotoMono-Light.ttf), SHA-256 `31F0914235681D2AC4E2345B31850DB9C84D47384A97A36F187AEB389C494B7E`.
- Replacement font atlas: `app/src/assets/font-atlas.png`, SHA-256 `b5dd1ffa496397362420ebbc5d3d017d95566d7a5847b811808b13117d7daff6`; generated with the repository generator from the bundled font at 64 px, weight 300, 16 columns; all 128 note cells are populated.
- Public Needolin reference used only for visual comparison, not redistributed: <https://silksongwiki.com/database/abilities-and-moveset/needolin/>; ability icon <https://silksongwiki.com/images/skills/needolin.avif>; gameplay screenshot <https://silksongwiki.com/images/skills/how-to-use-needolin-skill.avif>.
- Local package metadata and LICENSE files in `node_modules` for SpessaSynth, LAMEjs, mdi-react, and Workbox.
- Local Hornet icon design records and the installed checkpoint file checked on 2026-12-26; these records identify the generation model, workflow, and intermediate output described in section 2 but are not included in release artifacts.
- CivitAI model record for "RIN Flanime Illustrious - High-Quality Flat Anime": <https://civitai.com/models/1544647> (model ID 1544647, v5.0). The model API permission fields checked on 2026-12-26 are recorded in section 2; no conventional model license text was exposed by that API.
- Central notices and local license text files: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [`third_party/licenses/`](third_party/licenses/).
