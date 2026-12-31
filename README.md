# Hornet

Hornet is a local-first audio and MIDI workbench for assembling, aligning, and editing music material on a single timeline. It is built on [Signal](https://github.com/ryohey/signal) and adds a project-oriented workflow around local files, audio clips, MIDI clips, and score export.

> **Status: early development (pre-release).** Hornet is not yet a finished or self-contained application. The local Host Core is a separately versioned companion component; Windows desktop packaging stages it explicitly, while the web/development workflow still needs a separately started Host. The UI is currently Chinese-first, and the data format and UI may still change.
>
> Hornet starts directly into a local workspace. User accounts, cloud project storage, online publishing, Signal community pages, and remote MIDI loading through cloud functions have been removed.

Hornet is an independent fork. It is not affiliated with or endorsed by the Signal maintainers.

## What Hornet adds

- **Local-first projects.** Projects are saved as `.dhf` files with their audio and MIDI assets in local project folders. Auto-save and recent-project handling are built around that local workflow.
- **Audio and MIDI together.** Audio zones and MIDI clips share one timeline for playback, looping, alignment, trimming, moving, and mixing.
- **Editing workflow.** The piano-roll/subdivision view provides an independent project timing grid, per-measure snap settings, keyboard editing tools, velocity lanes, and a sustain-pedal lane.
- **MusicXML export.** A first implementation exports the current project to MusicXML from the in-memory project state.
- **Desktop-ready foundation.** The repository retains Signal's web app and Electron shell, including its MIDI, player, and editor packages.

Hornet is meant to be a focused workbench, not a replacement for a full DAW.

## Who it is for

- composers, arrangers, and transcription users who collect audio/MIDI output from local tools and want to assemble it in one place;
- people who prefer local project files and a lightweight editing workflow to a cloud-first sequencer;
- developers and researchers interested in a local-first music tool built on Signal's editing architecture.

Hornet is not intended for cloud collaboration, community sharing, or professional mixing/mastering workflows.

## Current limitations

- **Local file operations use the separate Host Core.** Opening, saving, deleting, and importing project files require the companion Host Core. Windows desktop packaging stages it; a clean web-only clone still needs a separately started development Host. See [HOST_CORE.md](HOST_CORE.md) and the [Hornet Host Core repository](https://github.com/jsk2562863/hornet-host-core).
- **Only the bundled default SoundFont is included.** Hornet bundles the MIT-licensed MuseScore Basic 0.2 SoundFont for the default instrument and metronome. Other local SoundFonts are user-provided and subject to their own licenses. See [KNOWN_ISSUES.md](KNOWN_ISSUES.md).
- **Windows-first development.** Current development and local file paths are Windows-oriented. Cross-platform packaging and setup are future work.
- **Chinese-first UI.** The Hornet interface is currently Chinese-first; English UI coverage is incomplete.
- **Local-only scope.** Hornet opens directly into the local workspace and does not require an account, connect to Signal authentication, or provide cloud project storage, online publishing, or community pages.
- **Remaining external runtime reference.** Google Fonts is still referenced by the app HTML. It is not used for accounts or project storage; see [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for details.
- **Unstable format.** The `.dhf` format and internal data structures are under active development and are not yet a stable public specification.

## Development

Frontend requirements: Node.js 24.x, pnpm 10, Git. See [DEVELOPMENT_SETUP.md](DEVELOPMENT_SETUP.md) for the complete Windows setup, including Host Core/Python, the Electron shell, tests, and packaging requirements.

From a checkout of this repository:

```sh
corepack enable
pnpm install
pnpm build
pnpm --dir app dev
```

Open `http://localhost:3000/edit` for the web app. A clean build is required once before the dev server in the current setup.

Checks currently used by the Hornet app:

```sh
pnpm --dir app typecheck
pnpm --dir app test
pnpm --dir app build
```

The full local workflow additionally needs the Host Core. The bundled default SoundFont is included; user-selected SoundFonts can be added in the app. See [HOST_CORE.md](HOST_CORE.md) for development Host configuration and Windows packaging, [CONTRIBUTING.md](CONTRIBUTING.md) for contributor setup, and [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for current gaps.

## Repository map

- `app/` — Hornet/Signal React application. Hornet-specific code is primarily under `app/src/features/hornet/`.
- `DEVELOPMENT_SETUP.md` — complete two-repository Windows development setup.
- `app/copy-license-notices.mjs` — build-time copy of third-party notices and license texts into browser and Electron renderer outputs.
- `packages/` — core domain, player, editor facades, and UI.
- `electron/` — inherited Electron desktop shell.
- `HOST_CORE.md` — Electron Host Core lifecycle, authentication, bridge, development, and packaging setup.
- `ASSET_INVENTORY.md` — artwork, soundfont, branding, font, and third-party asset provenance/licensing evidence and open decisions.
- `THIRD_PARTY_NOTICES.md` — third-party software/font notices and unresolved asset provenance.
- `third_party/licenses/` — full license texts referenced by the third-party notices.
- `WINDOWS_INSTALLER.md` — unsigned Squirrel.Windows preview build instructions and current verification status.
- `ARCHITECTURE.md` — current architecture and boundaries.
- `ROADMAP.md` — planned work and priorities.
- [FAQ.md](FAQ.md) — frequently asked questions about Hornet's scope, workflow, and roadmap.
- `KNOWN_ISSUES.md` — current limitations and release risks.
- `CONTRIBUTING.md` — development and contribution guidelines.

## License and third-party assets

See [LICENSE](LICENSE). Hornet-specific code and contributions are intended to be distributed under the MIT License. Hornet is based on Signal and retains Signal's copyright and license notice. The separate Hornet Host Core is intended to use the MIT License as well; its license and provenance record are kept in the companion repository. The MIT license does not relicense third-party assets or dependencies. The bundled MuseScore Basic 0.2 SoundFont is MIT-licensed; its license and acknowledgements are at [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>). Other SoundFonts remain subject to their own terms. Third-party software and font notices are collected in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), with full license texts under [`third_party/licenses/`](third_party/licenses/). Production browser and Electron renderer builds copy these notices, the asset inventory, and the license texts into `licenses/`, with a generated `licenses/index.html` landing page. The main application icon and platform branding use the Hornet icon set. Its tracked source, dimensions, colors, Needolin visual reference, and local generation-model evidence are recorded in [ASSET_INVENTORY.md](ASSET_INVENTORY.md). The generation model was identified from local records, but its license terms and the authority to relicense the derived icon under MIT remain unresolved. A visual review found no recognizable protected character or distinctive Needolin artwork, and no affiliation or permission from the Hollow Knight rights holders is claimed. The five former Signal UI SVGs and pencil cursor were replaced with independent drawings, and the note-label font atlas was regenerated from local Roboto Mono Light under SIL OFL 1.1; no Signal-inherited visual asset remains. This is not a completed comprehensive legal audit; see [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for details.

## Contributing

Contributions and bug reports are welcome. Hornet is in early development; please read [CONTRIBUTING.md](CONTRIBUTING.md) first and avoid posting personal project data, `.dhf` files, or audio recordings in issues and pull requests.

## FAQ

See [FAQ.md](FAQ.md) for answers about Hornet's scope, workflow, and roadmap.
