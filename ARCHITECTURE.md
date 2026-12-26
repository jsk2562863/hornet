# Hornet Architecture

> Working architectural snapshot for public preparation. It describes the current code, not a target architecture. Hornet is a fork of Signal and currently prioritizes local workflow stability over large refactors.

## 1. System at a glance

Hornet keeps Signal's React/TypeScript application, core domain packages, playback engine, editor packages, and Electron shell. Hornet-specific work adds a local project workflow, a Hornet overview view, an independent project timing grid, and MusicXML export.

```mermaid
flowchart LR
  subgraph RUNTIME["Browser or Electron renderer"]
    UI["app<br/>GlobalView and feature views"] --> LIB["@signal-app/*<br/>core, player, editor packages"]
    LIB --> AUDIO["Web Audio<br/>SoundFont synthesis"]
  end
  UI <--> BRIDGE["Electron Host bridge<br/>(packaged Windows) / Vite proxy (dev)"]
  BRIDGE <--> HOST["Host Core companion<br/>separate repository / artifact"]
  HOST <--> FILES["Local project folders<br/>.dhf + audio/MIDI assets"]
```

- The **app** owns UI and feature state and is the main integration point for Hornet.
- **`packages/core`** holds the MIDI/song domain state and its subscriptions.
- **`packages/player`** handles scheduling, synthesis, and audio rendering.
- The **Host Core companion** handles project-folder and asset operations on the local machine.
- Hornet does not initialize Firebase, expose user accounts, publish projects online, or load remote MIDI through Signal cloud functions.

## 2. Local Tool Host boundary

Hornet's primary workflow is local-first. The local file layer is provided by a
separately versioned Host Core companion (API version 1, Host version 0.1.0):

- Project folders, `.dhf` files, the asset inbox, and deletion/import operations
  are managed by the Host.
- On packaged Windows, Electron main starts the bundled Host Core, validates its
  health response, and keeps its per-launch bearer token out of renderer
  JavaScript. A restricted same-origin `hornet://app/host/...` bridge forwards
  only the documented Core routes to the loopback Host.
- In development the existing Vite `/host` proxy remains the bridge; the
  developer starts the Host separately and supplies its token server-side to
  Vite.
- The Host has explicit configurable directories and no automatic project
  migration. The app's `VITE_HORNET_PROJECTS_ROOT` and
  `VITE_HORNET_INBOX_DIR` settings control displayed/copied paths only; the
  Host remains the authority for actual file locations.

See [HOST_CORE.md](HOST_CORE.md) for the lifecycle, bridge, security boundary,
development setup, and packaging requirements. The Host artifact is not stored
in the main source tree.

## 3. Application and packages

### Hornet application code

Hornet-specific code is concentrated in `app/src/features/hornet/`:

- `GlobalView.tsx` — the main Hornet overview and application-level controller. It coordinates project tabs, the asset/track panels, the overview and subdivision views, timing controls, autosave, and Host integration. It is currently a large, highly connected module; extracting responsibilities is a later refactor.
- `timing/` — independent `ProjectTiming` model, measure boundaries, grid/snap settings, and timing display.
- `musicxml/` — MusicXML generation and notation rules.
- `dhfProjectSelection.ts` — selection of the authoritative `.dhf` file when duplicate project/root copies exist.
- `saveCoordinator.ts` and `workspaceSession.ts` — save coordination and workspace restoration.
- `projectStore.ts` — project/asset persistence integration.

### Inherited Signal packages

- `packages/core` — song/track/event domain model and repositories.
- `packages/player` — playback scheduling, SoundFont synthesis, and audio rendering.
- `packages/*-editor` — editor facades for piano roll, arrange view, controls, velocity, tempo, ruler, and event list.
- `packages/ui` — shared UI components.
- `electron/` — Electron shell and file-system integration.

## 4. Project data model

- **Project file:** `.dhf` is the primary project file. A typical project directory contains the project `.dhf` and its assets, with assets currently stored flat alongside the project.
- **Project tab:** the app persists a `ProjectTab` containing the MIDI song, a MIDI snapshot, `midiClips`, `audioZones`, asset metadata, `timing`, mixer state, and restore state such as scroll/current view/playback position.
- **MIDI:** Signal's `Song`/`Track` events are the underlying MIDI model. Hornet also persists `midiClips` and has a MIDI snapshot (`tab.midi`) for compatibility. These overlapping representations are a known source of save/load integrity risk and must stay synchronized.
- **Audio:** audio zones carry source audio, optional waveform peaks, source duration, timeline offset/length, per-clip playback rate, audio-track identity, and optional compound segments.
- **Timing:** Hornet keeps project timing separate from MIDI notes: measure anchors, time signatures, per-measure grid/snap settings, and boundary modes are stored alongside the project.
- **Restore:** autosave and workspace restoration use the project state plus local project files. The browser's legacy IndexedDB data is a migration source, not the primary new-project store.

## 5. Playback and editing path

- Playback is driven through the shared Web Audio clock and the `AudioZoneEngine`/player path. The player handles MIDI scheduling and SoundFont synthesis.
- Long audio can use streaming playback instead of fully decoding to PCM; waveform generation has separate resource limits.
- The overview timeline handles audio and MIDI clips, project playback, looping, and clip-level operations.
- The subdivision/piano-roll view handles MIDI note editing, timing/grid operations, velocity, sustain pedal, and keyboard shortcuts.
- MusicXML export reads the native in-memory project state rather than exporting a flattened MIDI file.

## 6. Inherited Signal design conventions

Hornet continues to follow Signal's core boundaries unless a Hornet-specific requirement says otherwise:

- App state uses Jotai; `@signal-app/core` keeps its internal state implementation private.
- App and core communicate through `useSyncExternalStore`-compatible subscriptions.
- Editor packages provide the path from the app to domain storage; app code does not access core internals directly.
- Performance-sensitive editors fetch data through focused hooks and avoid broad prop churn.
- Cross-platform differences stay behind helpers and services.

## 7. Current architectural constraints

1. **Large central module.** `GlobalView.tsx` combines many responsibilities. Splitting it is desirable eventually but must not block release stabilization.
2. **Duplicated MIDI state.** The `Song` events, `midiClips`, and `tab.midi` snapshot can diverge; save/load correctness needs focused tests before public release.
3. **External Host Core artifact.** The file layer lives in a separate companion
   repository. Windows packages stage it into `resources/host-core`, but the
   artifact is not committed to the main source tree.
4. **Asset licensing.** The default MuseScore Basic 0.2 SoundFont is bundled under MIT; user-provided SoundFonts and the retained local A320U GPL assets still require their own terms.
5. **Remaining external runtime reference.** Google Fonts remains in the app HTML. SoundFonts now load from bundled local assets; they do not carry project storage or authentication. See [KNOWN_ISSUES.md](KNOWN_ISSUES.md).
6. **Packaging.** Electron product metadata uses provisional Hornet values, and the application icons and AppX assets now use the supplied Hornet icon. The platform branding colors are aligned to the Hornet palette; the former Signal UI/cursor/font assets were replaced in Phase 5.5B. Packaging still needs review; the browser app remains the primary UI development surface while the Windows Electron build stages the Host Core.

## 8. Related documents

- [README.md](README.md)
- [HOST_CORE.md](HOST_CORE.md)
- [ROADMAP.md](ROADMAP.md)
- [KNOWN_ISSUES.md](KNOWN_ISSUES.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- Upstream Signal: https://github.com/ryohey/signal
