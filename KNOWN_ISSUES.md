# Known Issues

Hornet is in early development. This document lists current limitations and public-release risks; it is not a complete bug tracker.

## Public-release readiness

- **The Host Core is a separate companion component.** Opening, saving, importing, and deleting project files depends on the versioned Host Core artifact. Windows desktop packaging can stage it, but the artifact is not stored in the main source tree; web/development use still requires a separately started Host. See [HOST_CORE.md](HOST_CORE.md).
- **A320U GPL assets remain local and are not distributed.** The `A320U.sf2` and `A320U_drums.sf2` binaries are ignored by Git, and the A320U files are excluded from Electron packaging. The license notice remains tracked, while the GPL version ambiguity is unresolved; do not distribute the binaries without a compliance decision.
- **Signal-inherited artwork replacement is complete.** The 63 category-A Signal branding files (favicon, PWA icons, Electron icons, branded AppX images, and the two unused logo files) were replaced or removed using a supplied Hornet icon set, and the platform branding colors now use the Hornet palette. In Phase 5.5B the five remaining UI SVGs, the pencil cursor, and the note-label font atlas were replaced with independently recreated assets; no Signal-inherited visual asset remains in the source tree. The Hornet icon remains the brand master. Its local ComfyUI/Needolin-reference provenance is recorded, including identification of the generation checkpoint, but the model's license terms remain unresolved and no affiliation, endorsement, or permission from the game rights holders is claimed. A 2026-12-26 visual review found no recognizable protected character or distinctive Needolin artwork; that review is not a legal clearance.
- **License scope and third-party notices.** Hornet-specific code and contributions are intended to be distributed under the MIT License, with the upstream Signal copyright and MIT notice retained. The separate Hornet Host Core is also intended to use MIT, subject to the provenance confirmation recorded in its repository. The MIT license does not relicense third-party assets or dependencies. A central [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and selected full license texts exist, and the production browser and Electron renderer builds now copy them into `licenses/`. The transitive npm dependency notice bundle, Electron/Chromium notices, the Hornet icon's generation-model license terms, Host Core Python/PyInstaller notices, and LAMEjs source/relinking obligations still need a release review.
- **LAMEjs LGPL source/relinking obligations are unresolved.** `@breezystack/lamejs` 1.2.7 is statically imported and incorporated into the browser and Electron `main-*.js` bundle, not distributed as a separate module. The notice and license texts now ship in `licenses/`, but a corresponding-source tree/source offer and a practical relinking mechanism are not established. License text inclusion is not by itself evidence of LGPL compliance.

## Architecture and data

- **`GlobalView.tsx` is a large central module.** It combines project management, asset/track UI, overview and subdivision views, timing, playback coordination, autosave, and Host integration. This makes changes harder to isolate; splitting it is a later refactor.
- **MIDI state is represented in more than one place.** The `Song` event model, `midiClips`, and the `tab.midi` snapshot must stay synchronized. Divergence between them is a known save/load integrity risk.
- **The `.dhf` format is not yet a stable public specification.** Formats and internal fields may change during development.
- **Host Core setup is not fully self-contained in a clean clone.** The Host contract is documented and versioned in the companion repository and the Electron integration is described in [HOST_CORE.md](HOST_CORE.md), but a developer still needs to build or supply the separate Host artifact.

## Platform and UI

- **Windows-first.** Current Host paths, setup, and development workflow are Windows-oriented. macOS/Linux and cross-platform setup are not yet supported.
- **Electron branding and packaging are incomplete.** Product name and bundle identifiers use provisional Hornet values, publisher identity comes from signing environment variables, and this is an unsigned public preview. The 0.4.0-preview.1 Squirrel.Windows installer has been verified in an independent Windows 11 x64 virtual machine but is not code-signed; Windows 10 and other platforms are unverified. See [WINDOWS_INSTALLER.md](WINDOWS_INSTALLER.md). The application icons and AppX assets use the Hornet icon; the web app remains the primary development surface.
- **Chinese-first UI.** English UI coverage and user documentation are incomplete.

## Testing and packaging

- Local app unit tests, type checking, and the production build are used during development. End-to-end tests and the Hornet-specific test environment are currently outside this repository.
- The unsigned Squirrel.Windows installer preview has been verified in an
  independent Windows 11 x64 virtual machine. It remains an early preview
  without code signing. See [WINDOWS_INSTALLER.md](WINDOWS_INSTALLER.md).
- CI checks were inherited from Signal and do not yet cover Hornet's Host Core integration or end-to-end workflows.

## SoundFont licensing

- **Bundled default SoundFont:** `app/public/assets/soundfonts/MS-Basic.sf3` is the verified official MuseScore Basic 0.2 asset (byte-identical to MuseScore `MS Basic.sf3` in release `v4.7.8`) and is bundled for browser and packaged Electron use. Its MIT license and acknowledgements are included at [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>). The file's embedded metadata still calls itself `MuseScore_General_HQ v0.2`; this is also present in the official file. The production runtime now follows the TypeScript SoundFontRepository source and no longer uses the stale compiled JavaScript.
- **A320U SoundFonts remain local:** `A320U.sf2`, `A320U_drums.sf2`, and `A320U-license.txt` remain under `electron/assets/soundfonts` for now but are not runtime dependencies and are excluded from Electron packaging. Their local license file states GPL v2; embedded metadata says GPL v2 or later, while Debian's Denemo copyright records GPL-2. The full GPL text and source-distribution arrangements are not in this repository; do not distribute these files without resolving the GPL obligations.
- **Metronome:** it uses the bundled MuseScore Basic default SoundFont (Standard drum kit, notes 76/77) instead of Signal's A320U CDN. Metronome initialization errors are caught and logged without blocking editor startup. See [ASSET_INVENTORY.md](ASSET_INVENTORY.md) for the full inventory and evidence.

## Other asset provenance

- **Hornet icon:** The tracked source master is `app/src/images/hornet-icon.png` (1024×1024 RGBA, transparent background; primary colors `#EF433A` and `#FFCE86`). It was developed through a local ComfyUI workflow; the final master is a vector redraw derived from a ComfyUI-generated intermediate. Local records and workflow metadata identify the generation checkpoint as `rinFlanimeIllustrious_v50.safetensors`, matching CivitAI model 1544647 v5.0, [RIN Flanime Illustrious - High-Quality Flat Anime](https://civitai.com/models/1544647), by creator Rin_x0. No license text or model-level license metadata is stored locally; the CivitAI API reports permission flags (`allowCommercialUse: ["Image","RentCivit"]`, `allowDerivatives: true`, `allowNoCredit: true`, `allowDifferentLicense: false`) but no conventional license text. The model's exact license terms and whether they permit MIT redistribution of the vectorized icon remain unresolved. No individual authorship statement, affiliation, endorsement, or permission from the Hollow Knight rights holders is documented. A visual review found no recognizable protected character or distinctive Needolin artwork; this is not a legal clearance. The project owner has selected MIT for Hornet-specific project content.
- **Recreated UI and font assets:** The five UI SVGs, pencil cursor, and font atlas were replaced in Phase 5.5B. The new SVGs and cursor are independently drawn for Hornet; the atlas was regenerated from bundled Roboto Mono Light 3.001 under SIL OFL 1.1 using the repository generator. No Signal-inherited visual asset remains in the current source tree; superseded copies are retained only in local backup and are not distributed.
- See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [ASSET_INVENTORY.md](ASSET_INVENTORY.md) for notices, full license text references, the current branding inventory, and unresolved provenance.

## Security review summary

- No committed `.env` files, private keys, certificates, API keys, or other credentials were found in the tracked text files at the time of this review.
- Firebase, Firestore, authentication, community, and cloud deployment code and configuration were removed. Hornet does not initialize Firebase or target Signal infrastructure.
- Remaining external runtime reference: Google Fonts links in the app HTML. SoundFont loading now uses bundled local assets. Sentry initialization and its dependencies were removed in an earlier pass because the current build had no DSN or environment configured.

## Deferred

- Precise seek/alignment for very long VBR MP3 files remains a future investigation.
