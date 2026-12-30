# Windows Installer (Preview)

This repository can now build an unsigned Squirrel.Windows installer for
Windows x64. The first preview version is `0.4.0-preview.1`. The installer has
been verified in an independent Windows 11 x64 virtual machine; it is still an
unsigned preview and is not a stable release.

NuGet/Squirrel normalizes the NuGet package and Windows version metadata to
`0.4.0-preview1`. The Electron application version and installer filename use
`0.4.0-preview.1`.

## Build

Prerequisites:

- Windows x64
- Node.js 24.x, pnpm 10.34.5, and `npm ci --prefix electron`
- an extracted Host Core Windows artifact containing `HornetHostCore.exe` and
  `_internal`
- network access on the first build so the wrapper can fetch NuGet 8.0.1

From the Hornet repository root:

```powershell
$env:HORNET_HOST_CORE_DIR = "C:\path\to\hornet-host-core-0.1.0-windows-x64"
pnpm.cmd make:win:squirrel
```

The command builds the renderer and Electron main process, stages Host Core,
and runs Electron Forge with only the Squirrel maker. The default Windows
output is under `electron/out/make/squirrel.windows/x64/`. The installer is
named `Hornet-Setup-<version>.exe`.

Optional build settings:

- `HORNET_BUILD_ID` — write the package and make output under
  `electron/out/<id>/` instead of the default `electron/out/` directory.
- `HORNET_ELECTRON_ZIP_DIR` — use a local
  `electron-v<version>-win32-x64.zip` instead of downloading Electron.
- `HORNET_NUGET_EXE` — use a specific NuGet executable while preparing the
  Squirrel vendor directory.

Do not set `SQUIRREL_TEMP` when launching the installer; Squirrel also uses it
to choose the per-user installation root.

## Packaging details

- Electron Forge is unchanged. The new target is
  `@electron-forge/maker-squirrel`.
- Host Core remains bundled in `resources/host-core`; no separate Host Core
  installer is needed.
- Squirrel uses a prepared vendor directory with NuGet 8.0.1. The NuGet 2.8
  bundled with `electron-winstaller` fails while packing the bundled 51 MB
  SoundFont.
- The installer is per-user and installs under `%LOCALAPPDATA%\Hornet`. It
  creates Start Menu and Desktop shortcuts and registers an entry in Windows
  “Apps & Features”. The Start Menu shortcut is under the publisher folder
  `Hornet contributors`.
- `electron-squirrel-startup` handles Squirrel install/update/uninstall events.
  Those events do not create a window and do not start Host Core.
- Project files and user data are outside the install directory. Uninstalling
  does not remove `.dhf` projects or recordings. Squirrel intentionally leaves
  `.dead` and `Update.exe` in the install root; a later install replaces them.

## Signing status

The preview installer and its executables are unsigned. A downloaded installer
will normally trigger Windows SmartScreen or an “unknown publisher” prompt.
No code-signing credentials are configured in this repository.

## Verification status

The installer was verified in an independent Windows 11 x64 virtual machine.
Installation, shortcuts, Host Core startup and shutdown, project save/reopen,
audio/MIDI playback, uninstallation, and user-data preservation were checked.
Windows 10 and other platforms have not been verified. Code signing remains
future work.
