# Host Core integration

Hornet's project-file operations are served by the Local Tool Host Core from a
separately versioned companion repository at
https://github.com/jsk2562863/hornet-host-core. The Core's initial version is
**0.1.0** with **API version 1**; see the companion repository's README and
`docs/API.md` for its contract.

## Architecture

### Packaged Windows desktop

1. The Electron main process starts the bundled `HornetHostCore.exe` from
   `resources/host-core/` with explicit project, inbox, materials, log, and port
   arguments.
2. Main generates a fresh 256-bit bearer token, passes it to the Host only
   through the child environment, and polls the authenticated `/health`
   endpoint until the Core reports `hornet-host-core`, API version `1`, the
   required capabilities, authentication enabled, and loopback-only binding.
3. The packaged renderer is loaded from `hornet://app/edit.html`. Electron's
   protocol handler serves the built renderer files from `dist_renderer/` and
   mounts a restricted bridge at `hornet://app/host/...`.
4. Renderer code keeps using relative `/host/...` URLs. The bridge allow-lists
   the documented Core routes and methods, forwards to the loopback Host, adds
   the bearer token in the main process, strips the renderer's browser
   `Origin`, and streams request/response bodies.
5. The Host sees an authenticated native caller with no browser `Origin`.
   Packaged Electron therefore does not need to allow a `file://` or
   `hornet://` origin in the Host's origin allow-list.

The bearer token exists only in the Electron main process and the Host child's
environment. It is not sent over IPC, placed in `window.electronAPI`, stored in
local/session storage, included in URL parameters, or written to logs. The
renderer-readable Host status contains lifecycle metadata only.

The bridge does not accept arbitrary targets or path forwarding. It exposes
only:

- `GET /health`, `/projects`, `/file`, `/inbox`, `/inbox/file`,
  `/dhf/list`, `/dhf/file`
- `POST /save`, `/delete`, `/inbox/open`, `/dhf/save`, `/project/rename`,
  `/project/delete`

Optional-tool routes such as `/open-tool`, `/separate`, `/jobs`, and
`/muscriptor/ensure` are not forwarded. The old optional-tool launch items were
removed from the Hornet tool menu because the Core does not provide them.

### Development

In development Electron loads the Vite server at `http://localhost:3000/edit`
as before. Electron main does not start a Host in this mode; the developer
starts the Host separately and the existing Vite proxy forwards `/host`.

The Vite proxy is the trusted development bridge:

- `HORNET_HOST_URL` selects the target (default
  `http://127.0.0.1:8320`);
- `HORNET_HOST_TOKEN` supplies the token server-side;
- the proxy removes the browser `Origin` header and injects the bearer token.

These are server-side settings and must not use the `VITE_` prefix. A Vite
startup warning appears when `HORNET_HOST_TOKEN` is empty.

## Host lifecycle

- **Start:** on packaged Windows app readiness, before the window is created.
- **Readiness:** required health identity/API/capability checks must pass.
- **Port selection:** a free loopback port is selected for each attempt. Bind
  conflicts are retried with another port up to three attempts.
- **Timeout:** if the health check does not pass within 15 seconds, the Host is
  terminated and the startup failure is reported.
- **Failure:** missing executable, early exit, timeout, API/capability mismatch,
  or malformed health output become an explicit failed/incompatible status.
- **Unexpected termination:** an unexpected Host exit changes status to failed;
  the bridge then returns `503 host_unavailable`.
- **Visible failures:** the renderer subscribes to the main-process Host status
  (without token material) and displays a persistent alert for failed,
  incompatible, or stopped Hosts. Existing save failures remain visible in the
  save-status UI and now include the bridge's error message when available.
- **Stop:** `before-quit` stops the Host and waits for it to exit before
  allowing Electron to quit. A synchronous child-kill fallback covers abnormal
  process exit paths.
- **One instance:** the app starts the Host once per session, concurrent start
  calls share one startup attempt, and the Host's own project-directory lock
  also protects against a second writer.

No project migration, rename, or cleanup is performed on startup or restart.

## Directories and configuration

The packaged Windows app supplies these defaults:

| Setting | Default |
| --- | --- |
| Projects | `<Documents>/Hornet Projects` |
| Inbox | `<userData>/host/inbox` |
| Materials/output | `<userData>/host/out` |
| Host logs | `<userData>/host/logs` |

Each can be overridden at launch with `HORNET_HOST_PROJECTS_DIR`,
`HORNET_HOST_INBOX_DIR`, `HORNET_HOST_MATERIALS_DIR`, or
`HORNET_HOST_LOG_DIR`. Pointing the projects setting at an existing folder does
not move or rename anything inside it.

The renderer's `VITE_HORNET_PROJECTS_ROOT` and `VITE_HORNET_INBOX_DIR` remain
display/copy-path settings only; the Host is authoritative for actual paths.

## Development setup

Build or obtain the companion Host Core artifact first. Clone or obtain the
companion repository from https://github.com/jsk2562863/hornet-host-core, then
run the following from its root:

```powershell
.\scripts\build-windows.ps1
```

Set `HORNET_HOST_CORE_DIR` to the extracted
`hornet-host-core-0.1.0-windows-x64` artifact directory. Start the Host
separately with a development token and temporary project directories (replace
the paths with your own local temporary folders):

```powershell
$env:HORNET_HOST_TOKEN = "hornet-dev-only-token"
& "$env:HORNET_HOST_CORE_DIR\HornetHostCore.exe" `
  --projects-dir "$env:TEMP\hornet-dev\projects" `
  --inbox-dir "$env:TEMP\hornet-dev\inbox" `
  --materials-dir "$env:TEMP\hornet-dev\out" `
  --log-dir "$env:TEMP\hornet-dev\logs" `
  --port 8320
```

Then set the same token for the Vite process, for example in the ignored root
`.env.local`:

```dotenv
HORNET_HOST_TOKEN=hornet-dev-only-token
HORNET_HOST_URL=http://127.0.0.1:8320
```

Use `.env.local` only for local development; it is ignored by Git. Run
`pnpm --dir app dev` for the browser frontend, or `pnpm dev:electron` for the
Electron shell in development. Both load the Vite server and use its `/host`
proxy.

For integration tests without Electron:

```powershell
npm run test:host-core --prefix electron
```

The test runner uses temporary project directories and the built companion
artifact. Set `HORNET_HOST_CORE_DIR` to the extracted artifact directory, or
`HORNET_HOST_CORE_EXE` to the executable itself.

## Windows packaging

The packaged app includes the Core only when the Windows packaging process
stages it. Electron Forge's `extraResource` copies `electron/host-core` to
`resources/host-core`; `_internal` must stay next to `HornetHostCore.exe`.

`electron/scripts/prepare-host-core.js` stages the artifact:

- Set `HORNET_HOST_CORE_DIR` to the extracted
  `hornet-host-core-<version>-windows-x64` directory. It is required for
  Windows packaging; no Host Core artifact is committed to this repository.
- A missing or invalid artifact makes Windows packaging fail rather than
  silently producing an app without project-file support.

The existing `make:win` AppX path and generic Windows packaging path run the
staging step. No Host Core binary is assumed to be committed in the main
repository. The separate Squirrel.Windows installer path is documented in
[WINDOWS_INSTALLER.md](WINDOWS_INSTALLER.md); it is currently an unsigned
preview and has been verified in an independent Windows 11 x64 virtual machine.
Code signing remains future work.

## Verification scope and current limits

- The Host manager and bridge are covered by tests using temporary projects.
- Windows packaged Electron is the only target for automatic lifecycle
  management; macOS/Linux and production browser support remain out of scope.
- Optional AI tools are not included in the Core or packaged with it.
- The Squirrel installer is an unsigned preview. Code signing and verification
  of Windows 10 and other platforms remain future work.
