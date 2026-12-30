# Development Setup

This guide describes how to set up Hornet and its companion Hornet Host Core
repository for local development on Windows. It documents the current repository
configuration rather than introducing a new development environment.

Hornet is an early-development, Windows-first project. The web interface can be
started in a browser without the Host Core, but local project-file operations
(list, open, save, rename, delete, and material/inbox access) require a running
Host Core. In a packaged Windows desktop app, the Electron shell starts a bundled
Host Core automatically; in development the Host Core is started separately.

The development environment used to prepare this guide was:

- Windows 11 x64
- Node.js 24.19.0
- pnpm 10.34.5 (the version pinned by the repository)
- npm 11.17.0 (bundled with Node.js 24)
- Python 3.11.9 (64-bit)
- Git 2.56.1
- Windows PowerShell 5.1

Use these versions as the reference environment. Other versions within the
supported ranges may work, but were not checked for this guide. Verification
coverage is summarized at the end of the document.

## 1. Overview

There are two repositories:

- **Hornet** — the React/TypeScript web editor, Electron shell, shared packages,
  audio/MIDI code, documentation, and desktop packaging configuration.
- **Hornet Host Core** — a small Python HTTP service that performs local
  project-file and material operations.

In browser development, Hornet's renderer sends requests to `/host/...` paths.
The Vite development server proxies those requests to the separately running Host
Core, adds the bearer token, and removes the browser's `Origin` header. In
packaged Electron, the main process starts the bundled Host Core and exposes a
restricted bridge instead.

For most UI work, the browser development path is enough. Use Electron
development when working on desktop shell behavior. Use the packaging section
only when you need a Windows application build.

The development workflow does not require Docker or any cloud service.

## 2. Prerequisites and required software

### Windows

- 64-bit Windows (x64) is the documented development and packaging target.
- The Windows AppX manifest targets `Windows.Desktop` with
  `MinVersion="10.0.14316.0"` and `ProcessorArchitecture="x64"`. That value is
  packaging metadata, not a claim that Hornet has been verified on every Windows
  version/build at or above it; the verified environment for this guide was
  Windows 11 x64.
- Windows on ARM (ARM64) and 32-bit Windows are not documented development
  targets. macOS/Linux desktop setup is also not currently supported by the
  project documentation.

### Requirements by workflow

The basic browser setup is much smaller than the Electron and packaging setups.
Use the row that matches your task.

| Workflow | What is required |
| --- | --- |
| Basic browser UI (`pnpm.cmd --dir app dev`, no local file operations) | Windows x64, Node.js 24.x, pnpm 10.34.5, Git, and a web browser |
| Browser development with local project files | The basic browser setup plus Python 3.11+ and a Host Core running from source |
| Electron desktop development (`pnpm.cmd dev:electron`) | The full browser setup, including Host Core for local project files, plus `npm.cmd ci --prefix electron` |
| Unpackaged Windows app (`pnpm.cmd package:electron`) | Electron dependencies and a built Host Core artifact (see section 8 for the Host Core build requirements) |
| AppX/make packaging (`pnpm.cmd make:win`) | The packaging setup above plus the AppX manifest helper dependencies, `electron/.env`, and publisher/certificate/signing settings |

`npm.cmd ci --prefix electron` is not needed for basic browser development; it is
required for Electron development and Windows packaging. AppX publisher
credentials, certificates, signing configuration, and `WINDOWS_*` AppX identity
values are not required for ordinary browser development, Electron development,
Host Core source runs, or Host Core unit tests. They are consumed only by the
AppX/make packaging path.

### Required tools

| Tool | Requirement | Notes |
| --- | --- | --- |
| Node.js | 24.x; the repository uses `>=24 <25` and `.nvmrc` contains `24` | Verified with 24.19.0 |
| pnpm | 10.34.5 | Pinned in `package.json` as `packageManager`; use Corepack |
| npm | Bundled with Node.js 24 | For Electron development and Windows packaging; not needed for basic browser development |
| Python | 3.11 or newer for running Host Core from source; **exactly 3.11 x64** for building its Windows executable | Verified with 3.11.9, 64-bit |
| PowerShell | 5.1 or newer | Used by the Host Core build script; verified with Windows PowerShell 5.1 |
| Git | Any current Git for Windows | Verified with 2.56.1 |

Host Core has no Python runtime dependencies. The build script creates its own
virtual environment and installs the pinned build dependency, PyInstaller 6.22.3.

Install 64-bit Node.js 24.x and Python 3.11 from their official installers. If
`python` is not available on `PATH`, use the Windows Python launcher command
`py -3.11` in the commands below. If `python` opens the Microsoft Store instead
of running Python, use `py -3.11` or repair the Python installation and enable
its launcher/PATH option.

The commands below use the `.cmd` forms `pnpm.cmd` and `npm.cmd`. These work in
Windows PowerShell even when PowerShell script execution is restricted. The
shorter `pnpm` and `npm` commands used elsewhere in the repositories are
equivalent when their PowerShell shims are allowed.

## 3. Obtain both repositories

The examples use `C:\dev` as a workspace. Use any directory you control, but keep
both repositories in separate folders.

```powershell
New-Item -ItemType Directory -Force -Path C:\dev | Out-Null
Set-Location C:\dev

git clone https://github.com/jsk2562863/hornet-host-core.git
git clone https://github.com/jsk2562863/hornet.git
```

The resulting layout is:

```text
C:\dev\hornet-host-core
C:\dev\hornet
```

Both clones check out the `main` branch. If you already have a checkout, use that
directory instead. Do not copy personal `.dhf` projects, recordings, or
credentials into either repository.

## 4. Install dependencies

### Hornet frontend and workspace packages

```powershell
Set-Location C:\dev\hornet
corepack enable
pnpm.cmd --version
pnpm.cmd install --frozen-lockfile
```

`corepack enable` makes the pnpm version pinned by the repository available.
`pnpm.cmd --version` should print `10.34.5`. The frozen-lockfile install uses the
checked-in `pnpm-lock.yaml`, matching the repository CI workflow.

If `corepack enable` reports an access error, see
[Common setup problems](#9-common-setup-problems-and-solutions).

The root pnpm workspace contains the application and workspace packages. The
Electron package is intentionally separate: it has its own `package-lock.json`
and uses npm.

### Electron shell

```powershell
Set-Location C:\dev\hornet
npm.cmd ci --prefix electron
```

This installs the Electron shell's dependencies. It is required for desktop
development, the Electron Host Core integration tests, and Windows app
packaging. It is not required for browser development, including browser
development with a separately started Host Core.

The clean Electron installation was not completed in the environment used to
prepare this guide and remains an explicit unverified limitation; see
[Verification notes](#verification-notes). The command uses the checked-in
`electron/package-lock.json`. Do not replace the lockfile or change dependency
versions to work around a local download problem.

### Host Core

No `pip install` is required to run Host Core from source. The Python source is
started with `PYTHONPATH=src`, as shown in the next section.

The optional `host-core` Windows packaging build installs PyInstaller into the
repository-local `.build-venv`; follow the instructions in
[Hornet Host Core's Windows packaging guide](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/WINDOWS_PACKAGING.md)
and the build section below.

## 5. Host Core configuration and startup

Host Core is a loopback-only service. Its defaults are:

| Setting | Default |
| --- | --- |
| Projects directory | `<Documents>\Hornet Projects` |
| Inbox directory | `%LOCALAPPDATA%\Hornet\Host\inbox` |
| Materials/output directory | `%LOCALAPPDATA%\Hornet\Host\out` |
| Log directory | `%LOCALAPPDATA%\Hornet\Host\logs` |
| Port | `8320` |

The bundled `config.example.json` sets the Windows paths and allows the Vite
origins `http://127.0.0.1:3000` and `http://localhost:3000`. Configuration
precedence is command line, environment variables, JSON config file, then
defaults. The Host always binds to `127.0.0.1`.

For development, use temporary project folders rather than your real Hornet
projects. Open a second PowerShell window and keep this command running:

```powershell
Set-Location C:\dev\hornet-host-core
$env:PYTHONPATH = "src"
$devRoot = Join-Path $env:TEMP "hornet-dev"

py -3.11 -m hornet_host_core `
  --config config.example.json `
  --token "hornet-dev-only-token" `
  --projects-dir (Join-Path $devRoot "projects") `
  --inbox-dir (Join-Path $devRoot "inbox") `
  --materials-dir (Join-Path $devRoot "out") `
  --log-dir (Join-Path $devRoot "logs") `
  --port 8320
```

The Host prints a line such as `Hornet Host Core 0.1.0 (API 1) listening on
http://127.0.0.1:8320` and keeps running in the foreground. Stop it with
`Ctrl+C`. The directories are created automatically.

The fixed token in this guide, `hornet-dev-only-token`, is exclusively for
isolated local development on the loopback interface. It must never be used in
production, reused for any real deployment, committed, or shared as a
credential. It exists only to keep the Vite proxy's local token stable across
restarts. If you omit `--token`, the Host generates a token and prints it to
standard error; that token changes on every launch.

If you need to use the built standalone executable instead, build it first (see
[Building the Windows application](#8-building-the-windows-application)), then
run the executable with the same directories and token:

```powershell
$env:HORNET_HOST_CORE_DIR = "C:\dev\hornet-host-core\artifacts\hornet-host-core-0.1.0-windows-x64"
& "$env:HORNET_HOST_CORE_DIR\HornetHostCore.exe" `
  --projects-dir (Join-Path $env:TEMP "hornet-dev\projects") `
  --inbox-dir (Join-Path $env:TEMP "hornet-dev\inbox") `
  --materials-dir (Join-Path $env:TEMP "hornet-dev\out") `
  --log-dir (Join-Path $env:TEMP "hornet-dev\logs") `
  --token "hornet-dev-only-token" `
  --port 8320
```

Only one Host Core process can lock a given projects directory. If a launch
reports a lock error, stop the earlier Host process before starting another.

More Host Core details are in the [Host Core README](https://github.com/jsk2562863/hornet-host-core/blob/main/README.md),
[Host API documentation](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/API.md),
and [repository relationship](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/RELATIONSHIP.md).

## 6. Hornet development startup

### Configure the Vite-to-Host connection

Create or edit the ignored root file `C:\dev\hornet\.env.local`. It must contain
the same token and URL as the running Host Core:

```dotenv
HORNET_HOST_TOKEN=hornet-dev-only-token
HORNET_HOST_URL=http://127.0.0.1:8320
```

If the file does not exist yet, you can copy the example first:

```powershell
Set-Location C:\dev\hornet
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
notepad .env.local
```

The token in the example is a local-only development placeholder and must never
be reused in production. Do not commit `.env.local`. These settings are
server-side Vite settings and must not use a `VITE_` prefix; a `VITE_`-prefixed
token would be exposed to browser code. The Host Core must be running before you
use local file operations.

### Initial workspace build

The current setup requires a clean workspace build once before starting the dev
server:

```powershell
Set-Location C:\dev\hornet
pnpm.cmd build
```

This builds the workspace packages and the app. Generated output is ignored by
Git.

### Browser frontend

```powershell
Set-Location C:\dev\hornet
pnpm.cmd --dir app dev
```

Open [http://localhost:3000/edit](http://localhost:3000/edit). The Vite config
binds to `127.0.0.1:3000` and opens `/edit`. If `localhost` does not resolve on
your machine, use [http://127.0.0.1:3000/edit](http://127.0.0.1:3000/edit).

The app is usable without the Host for UI-only work, but opening, saving, and
importing projects requires the Host Core from the preceding section. A Vite
warning that `HORNET_HOST_TOKEN` is not configured means the `.env.local` token
is missing or Vite was not restarted.

### Electron development shell

After installing the Electron dependencies and with Host Core running:

```powershell
Set-Location C:\dev\hornet
pnpm.cmd dev:electron
```

This starts the Vite server and the Electron development shell together. Do not
start a second `pnpm.cmd --dir app dev` on the same port at the same time. In
development, Electron does not start its own Host Core; the Vite `/host` proxy
continues to forward to the separately started Host.

## 7. Running tests

### Hornet workspace and app

From the Hornet checkout:

```powershell
Set-Location C:\dev\hornet
pnpm.cmd test
pnpm.cmd --dir app typecheck
pnpm.cmd --dir app test
pnpm.cmd --dir app build
```

`pnpm.cmd test` runs the Turbo workspace tests. The app-specific commands are
the current checks listed in the main repository README. `pnpm.cmd --dir app
build` performs a production build of the browser app.

The repository CI workflow contains the commands:

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd lint
pnpm.cmd build:app
pnpm.cmd test
```

The CI workflow currently runs the lint step as non-blocking while the workspace
and app lint backlog is addressed; the build and test steps remain blocking.
Lint currently reports pre-existing Biome diagnostics (including tracked
JavaScript files under `packages/`). That is a known repository condition, not
an installation problem. The README's app-specific checks above are the reliable
local baseline.

### Hornet Host Core

From the Host Core checkout:

```powershell
Set-Location C:\dev\hornet-host-core
$env:PYTHONPATH = "src"
py -3.11 -m unittest discover -s tests -v
```

The tests use Python's standard library and temporary directories. They do not
need the Windows executable or a virtual environment.

### Electron/Host Core integration

This test needs the Electron dependencies and a built Host Core artifact:

```powershell
Set-Location C:\dev\hornet
$env:HORNET_HOST_CORE_DIR = "C:\dev\hornet-host-core\artifacts\hornet-host-core-0.1.0-windows-x64"
npm.cmd run test:host-core --prefix electron
```

Set `HORNET_HOST_CORE_DIR` to the directory containing `HornetHostCore.exe` and
`_internal`; alternatively set `HORNET_HOST_CORE_EXE` to the executable itself.
Without one of these variables, the integration tests are skipped with a message
and do not exercise the Host. The repository CI workflow does not currently run
these Electron integration tests.

## 8. Building the Windows application

The current Windows build has two stages: build the Host Core artifact, then
package Hornet. The Host Core artifact is not committed to the Hornet
repository.

### Build the Host Core artifact

Requirements are Windows x64, PowerShell 5.1 or newer, Python 3.11 x64, and
network access for the pinned PyInstaller build dependency. From the Host Core
checkout:

```powershell
Set-Location C:\dev\hornet-host-core
.\scripts\build-windows.ps1
```

If PowerShell blocks the script:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

If Python 3.11 is not found automatically:

```powershell
.\scripts\build-windows.ps1 -Python "C:\Path\To\Python311\python.exe"
```

The script creates
`artifacts\hornet-host-core-0.1.0-windows-x64\HornetHostCore.exe` and adjacent
`_internal\` runtime files, plus a `.zip` archive. Keep the executable and
`_internal` directory together. The script uses the repository-local
`.build-venv` and temporary build directories; those are ignored by Git. The
build was not re-run as part of this documentation pass; the source startup,
version output, and unit tests were verified.

### Package the Hornet desktop app

First install the Electron dependencies:

```powershell
Set-Location C:\dev\hornet
npm.cmd ci --prefix electron
```

For the AppX/make path only, also install the manifest helper:

```powershell
npm.cmd ci --prefix electron/scripts/generate-appx-manifest
```

The manifest helper is not needed for basic browser development or for
`pnpm.cmd package:electron`.

Then point packaging at the extracted Host Core artifact. The directory must
contain `HornetHostCore.exe` and `_internal`:

```powershell
$env:HORNET_HOST_CORE_DIR = "C:\dev\hornet-host-core\artifacts\hornet-host-core-0.1.0-windows-x64"
```

For an unpackaged Windows application directory:

```powershell
Set-Location C:\dev\hornet
pnpm.cmd package:electron
```

The existing AppX/make path is:

```powershell
Set-Location C:\dev\hornet
pnpm.cmd make:win
```

The `make:win` path currently has additional Windows AppX prerequisites that are
not provided by a fresh clone. It reads `BUILD_VERSION` and AppX publisher and
package-identity values from the ignored `electron/.env` file. The AppX maker
also reads certificate settings. Install the
`electron/scripts/generate-appx-manifest` dependencies as shown above before
using this path. Do not commit `electron/.env`, `electron/host-core`, or the
generated `electron/out` output.

The scripts currently read these variable names from `electron/.env`:

- `BUILD_VERSION` — required by the `make`/`bump` scripts.
- `WINDOWS_PUBLISHER`, `WINDOWS_CERTIFICATE_NAME`,
  `WINDOWS_CERTIFICATE_PASSWORD`, `WINDOWS_PUBLISHER_DISPLAY_NAME` — certificate
  and publisher settings used by `electron/forge.config.js`.
- `WINDOWS_PACKAGE_IDENTITY_NAME`, `WINDOWS_PACKAGE_DISPLAY_NAME`,
  `WINDOWS_PACKAGE_DESCRIPTION` — package identity and manifest values used by
  the AppX manifest generator.

The repository's current release notes describe code signing, a verified
clean-machine installer, and the final Electron/Chromium notice bundle as
remaining packaging work. The complete signed AppX/installer path has not been
verified end-to-end. Treat `pnpm.cmd package:electron` as the development app
package path and `pnpm.cmd make:win` as the existing but not yet release-ready
AppX path. The packaging commands in this section were not completed
end-to-end during this documentation verification; see [HOST_CORE.md](HOST_CORE.md)
and [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

An initial Squirrel.Windows installer path is documented in
[WINDOWS_INSTALLER.md](WINDOWS_INSTALLER.md). It produces an unsigned
0.4.0-preview.1 preview. The installer has been verified in an independent
Windows 11 x64 virtual machine; code signing remains future work.

## 9. Common setup problems and solutions

### `npm` or `pnpm` is blocked by PowerShell

Use the `.cmd` forms shown throughout this guide:

```powershell
npm.cmd --version
pnpm.cmd --version
```

Alternatively, adjust the execution policy for your user, but that is not
required for Hornet development. Using `.cmd` avoids the issue without changing
system policy.

### `pnpm` is not recognized, or Corepack cannot write its shims

Run `corepack enable` from an Administrator PowerShell once, then open a new
PowerShell window. If you cannot use an Administrator window, install the
repository-pinned version for your user and reopen the terminal:

```powershell
npm.cmd install -g pnpm@10.34.5
pnpm.cmd --version
```

Do not install a later pnpm major just to clear an update notification; the
repository pins 10.34.5.

### Node.js version is wrong

Check with `node --version`; it must be a 24.x release. The repository declares
`>=24 <25` in `package.json` and `24` in `.nvmrc`. Install Node.js 24.x and use a
new terminal.

### Python is not found or the build rejects its version

Use `py -3.11` for Windows commands. `py -3.11 --version` and
`py -3.11 -c "import struct; print(struct.calcsize('P')*8)"` should report
Python 3.11.x and 64. The Host Core executable build requires exactly Python
3.11, 64-bit; Python 3.12 or newer can run the source but is not accepted by the
current packaging script. If 3.11 is installed elsewhere, pass
`-Python "C:\Path\To\Python311\python.exe"` to the build script.

### Local file operations are unavailable or return 401

Make sure:

1. The Host Core process is still running and is listening on
   `http://127.0.0.1:8320`.
2. `HORNET_HOST_TOKEN` in the Hornet root `.env.local` exactly matches the token
   used by the Host.
3. Vite was restarted after editing `.env.local`.
4. The token is not prefixed with `VITE_`.

The Vite proxy strips the browser `Origin` and adds the token server-side. If
you change the Host port, update `HORNET_HOST_URL` accordingly and add the new
frontend origin if you call the Host directly.

### Port 3000 or 8320 is already in use

Another dev server or Host Core process may still be running. Stop the earlier
process before starting a new one. To inspect the current listener on Windows:

```powershell
Get-NetTCPConnection -LocalPort 8320 -State Listen
```

The Host Core refuses a second process that uses the same projects directory
because it locks that directory. Stop the previous Host Core and retry.

### The app build fails with an access-denied error while using `%TEMP%`

Some restricted Windows installations deny a child process access to the
system temporary directory. If Vite/esbuild or another build tool reports an
access-denied error while cleaning temporary files, point `TEMP` and `TMP` at a
writable folder inside the checkout for that terminal session:

```powershell
$env:TEMP = "C:\dev\hornet\.tmp"
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
```

Then rerun the failing command. Remove the `.tmp` folder after use if you do not
need it.

### Packaging reports that Host Core is not staged

Set `HORNET_HOST_CORE_DIR` to the extracted directory, not to the `.zip` file,
and make sure that directory contains both `HornetHostCore.exe` and `_internal`.
The build produces this directory under
`artifacts\hornet-host-core-0.1.0-windows-x64`.

### `make:win` fails looking for `electron/.env`

The current `make` path reads `electron/.env` for `BUILD_VERSION` and AppX
settings. That file is intentionally ignored by Git and is not supplied by a
fresh clone. This guide lists the required variable names in the packaging
section. The AppX path also needs the helper dependencies installed with
`npm.cmd ci --prefix electron/scripts/generate-appx-manifest`. A complete signed
AppX build is not currently a verified clean-clone workflow.

### Linting reports errors in a fresh checkout

The current repository has pre-existing Biome diagnostics, including tracked
JavaScript files under `packages/`. These are not caused by installing
dependencies. The commands currently used by the app README are `typecheck`,
`test`, and `build`; use those as the local baseline until the lint backlog is
addressed.

## 10. Related documentation

### Hornet

- [README.md](README.md) — project overview and the current short development
  commands.
- [HOST_CORE.md](HOST_CORE.md) — Host Core lifecycle, authentication, bridge, and
  packaging integration.
- [CONTRIBUTING.md](CONTRIBUTING.md) — contribution conventions and checks.
- [ARCHITECTURE.md](ARCHITECTURE.md) — application architecture.
- [KNOWN_ISSUES.md](KNOWN_ISSUES.md) — current limitations and release risks.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — third-party notices.

### Hornet Host Core

- [Host Core README](https://github.com/jsk2562863/hornet-host-core/blob/main/README.md)
- [Host Core API](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/API.md)
- [Host Core Windows packaging](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/WINDOWS_PACKAGING.md)
- [Relationship to Hornet](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/RELATIONSHIP.md)
- [Legacy material migration notes](https://github.com/jsk2562863/hornet-host-core/blob/main/docs/MIGRATION.md)

## Verification notes

The guide was checked against the current release on 2026-12-26.

The following steps succeeded during the documentation pass:

- clean `pnpm.cmd install --frozen-lockfile` with pnpm 10.34.5;
- clean `pnpm.cmd build`, `pnpm.cmd test`, and
  `pnpm.cmd --dir app typecheck`;
- Host Core version output, all 16 Host Core unit tests, and Host Core startup
  from source followed by a successful authenticated `/health` request;
- Vite dev server startup and an HTTP 200 response for `/edit`;
- a successful `/host/health` request through the Vite proxy to a running Host
  Core;
- Electron Host Core integration tests (8 tests) using an existing Electron
  dependency installation and the built Host Core artifact.

The following steps were not completed or verified in this pass:

- a clean `npm.cmd ci --prefix electron` install stalled in the documentation
  environment and its cause was not determined; this remains an explicit
  unverified limitation, and the Electron integration tests were therefore run
  against an existing Electron dependency installation;
- rebuilding the Host Core Windows executable with `build-windows.ps1`;
- building the packaged Windows app with `pnpm.cmd package:electron`, including
  the Electron Forge packaging step;
- building the AppX/make path with `pnpm.cmd make:win`, including signing,
  publisher, and clean-machine installer behavior;
- starting the Electron development shell with `pnpm.cmd dev:electron`.

Known repository issue: the workspace and app lint commands currently report
pre-existing Biome diagnostics. This is unrelated to a fresh installation.
