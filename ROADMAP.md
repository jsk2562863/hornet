# Hornet Roadmap

Hornet is in early development. This roadmap is a direction, not a promise; no dates are attached and priorities may change. Release-readiness work comes before larger refactors.

## Guiding principles

- Keep projects local, recoverable, and owned by the user.
- Do not break the existing playback, timing, or save chain for edge cases.
- Prefer small, tested improvements over broad rewrites.
- Keep upstream attribution and respect third-party licenses.
- Remove Signal branding and upstream operational configuration from Hornet-facing surfaces.

## Now — Public-preview readiness

- **Finish the local workflow integration.** The Host Core now has a clearly versioned companion package with documented protocol, Electron lifecycle, and configurable directories. Remaining work is packaging/clean-machine verification and broader platform support.
- **Finish identity cleanup.** The category-A Signal logos, application icons, Windows tile assets, and the seven former Signal UI/cursor/font assets have been replaced or removed. Client-facing strings still need clearance or replacement. Package metadata, Electron identifiers, funding/CODEOWNERS entries, deployment configuration, and auth/cloud/community code have been removed.
- **Review the remaining external reference.** Review the Google Fonts dependency separately; it does not provide local project storage or accounts. The default SoundFont is now the bundled MIT-licensed MuseScore Basic 0.2 asset.
- **Complete licensing and notices.** Hornet-specific code, contributions, and the separate Host Core are intended to use MIT, with the upstream Signal notice retained. The Hornet icon remains the outstanding artwork record: confirm the generation model's license terms and individual authorship/ownership documentation, or replace the icon. Complete third-party notices and resolve the LAME.js LGPL obligations.
- **Finish public setup documentation.** Verify README commands with the companion Host Core and the bundled default SoundFont, and update inherited docs (`CLAUDE.md`, `app/README.md`, application manifest, package metadata).

## Next — Reliable local editing

- Improve `.dhf` save/load integrity tests and reduce divergence between the MIDI event model, `midiClips`, and `tab.midi`.
- Bring end-to-end tests into the repository and run appropriate Hornet-focused checks in CI.
- Define a Windows packaging/install flow and test setup on a clean machine.
- Improve onboarding for the Host and asset folders, and plan English UI/documentation coverage.

## Later — Maintainability and distribution

- Split `GlobalView.tsx` into focused modules and reuse upstream editor packages where practical.
- Extend audio editing, export, and long-audio handling beyond the current workflow.
- Redesign the UI and complete internationalization.

## Not planned for the current stage

- Cloud collaboration, community sharing, or account features in the Hornet workflow.
- Replacing a full commercial DAW.
- A plugin/ecosystem architecture.

## Deferred

- Precise seek/alignment for very long VBR MP3 files. This is tracked as a future investigation and should not block the current audio/MIDI architecture work.

See [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for the current limitations and [ARCHITECTURE.md](ARCHITECTURE.md) for the current structure.
