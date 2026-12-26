# Contributing to Hornet

Thanks for your interest in Hornet. The project is in early development, so public contribution processes are still being prepared. This guide describes the working conventions and the current expectations.

Before contributing, read:

- [README.md](README.md)
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [KNOWN_ISSUES.md](KNOWN_ISSUES.md)
- [ROADMAP.md](ROADMAP.md)

## Development environment

Hornet frontend development currently uses:

- Node.js 24.x
- pnpm 10 (via Corepack)
- Git

The current development and local-file workflow is Windows-first. A full local Hornet workflow also needs the separately versioned Host Core companion and SoundFont assets; the Host artifact is not stored in this repository. See [HOST_CORE.md](HOST_CORE.md) and [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

For the complete two-repository Windows walkthrough, including Electron,
Host Core setup, tests, and packaging, see
[DEVELOPMENT_SETUP.md](DEVELOPMENT_SETUP.md).

## Setup

From a checkout of this repository:

```sh
corepack enable
pnpm install
pnpm build
pnpm --dir app dev
```

The app is served at `http://localhost:3000/edit`.

To exercise local file operations in development, start the Host Core separately
and configure `HORNET_HOST_TOKEN` and `HORNET_HOST_URL` for the Vite proxy. The
token is server-side only and must not use a `VITE_` prefix. See
[HOST_CORE.md](HOST_CORE.md) for the commands and the current Windows packaging
staging requirements.

## Checks

Run the checks relevant to your change:

```sh
pnpm --dir app typecheck
pnpm --dir app test
pnpm --dir app build
```

Additional workspace checks are available through the root scripts, including `pnpm lint` and `pnpm check`. End-to-end tests are currently kept outside this repository.

## Making changes

- Keep pull requests focused and explain the problem, the approach, and how you tested it.
- Add or update tests for behavior changes.
- Include reproduction steps and screenshots for UI changes when they help.
- Do not rewrite shared branch history or force-push shared branches.
- Keep commits clear and avoid mixing unrelated cleanup with a behavior change.

## Project data and privacy

- Never commit real `.dhf` projects, recordings, personal paths, `.env.local`, credentials, or other private data.
- Use synthetic or temporary projects and generated test data.
- Do not run cleanup or test operations against real user project directories.
- Issues and pull requests are accepted in English or Chinese. Please remove personal paths and project names from logs and screenshots.

## Third-party code and assets

- Only add code or assets that you have the right to contribute and that are compatible with the project's licensing.
- Document the source and license of new third-party assets.
- When adding or updating a dependency or bundled asset, update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and add the required full license text under [`third_party/licenses/`](third_party/licenses/). Do not describe the repository as having completed a comprehensive legal audit.
- The five former Signal UI SVGs, pencil cursor, and font atlas were independently recreated in Phase 5.5B; prefer new original or OFL-compatible artwork for further UI work. The Hornet icon source master is `app/src/images/hornet-icon.png`; preserve its documented local provenance and do not add recognizable third-party character or brand artwork. The project's MIT decision covers Hornet-specific project content; third-party assets and their licenses remain separate.
- The verified MuseScore Basic 0.2 SoundFont is bundled under the MIT license; its license and acknowledgements are at [MS Basic_License.md](<app/public/assets/soundfonts/MS Basic_License.md>). Do not add other SoundFont binaries without maintainer approval and the required license notices.
- Hornet is local-only: user accounts, cloud storage, online publishing, and Signal community/auth features have been removed. Do not reintroduce them without maintainer approval.

## Licensing and contribution terms

Hornet-specific source code and contributions are intended to be distributed under the MIT License in [LICENSE](LICENSE). The upstream Signal copyright and MIT notice are retained alongside the Hornet contributors notice. By submitting a code contribution, you agree that it may be distributed under the MIT License and confirm that you have the right to contribute it under those terms. Third-party code, fonts, artwork, and SoundFonts remain under their own licenses; this contribution statement does not grant permission for assets that are not yours to contribute. If you are unsure whether you can contribute a piece of code or an asset, ask before submitting it.

## Security

Do not publish credentials or exploitable details in a public issue. A dedicated security reporting policy will be added before public release. Hornet is local-only; do not reintroduce upstream Signal Firebase/Vercel or auth/cloud infrastructure.
