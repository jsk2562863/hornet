import { app, BrowserWindow, Menu, protocol, shell } from "electron"
import log from "electron-log"
import squirrelStartup from "electron-squirrel-startup"
import windowStateKeeper from "electron-window-state"
import { existsSync } from "fs"
import path from "path"
import {
  APP_ENTRY_URL,
  APP_PROTOCOL,
  createAppProtocolHandler,
} from "./appProtocol"
import { getArgument } from "./arguments"
import { defaultMenuTemplate } from "./defaultMenu"
import type { HostStatus } from "./HostStatus"
import { createHostBridge } from "./hostBridge"
import { HostCoreManager, type HostDirectories } from "./hostCore"
import { Ipc } from "./ipc"
import { registerIpcMain } from "./ipcMain"
import { menuTemplate } from "./menu"

const isMas = process.mas === true
const isSquirrelStartup = squirrelStartup

// Squirrel launches the app with helper arguments for install, update, and
// uninstall. Let electron-squirrel-startup handle shortcuts and exit before
// this app can create a window or start Host Core.
if (isSquirrelStartup) {
  app.quit()
}

log.initialize()

log.info(
  "electron:launch",
  `v${app.getVersion()}, platform: ${process.platform}, arch: ${process.arch}, env: ${process.env.NODE_ENV}, isPacked: ${app.isPackaged}, isMas: ${isMas}, userData: ${app.getPath("userData")}`,
)

process.on("uncaughtException", (err) => {
  log.error("electron:event:uncaughtException")
  log.error(err)
  log.error(err.stack)
})

process.on("unhandledRejection", (err) => {
  log.error("electron:event:unhandledRejection")
  log.error(err)
})

let onOpenFile: (filePath: string) => void = () => {}
let onDropFileOnAppIcon: (filePath: string) => void = () => {}
let mainWindow: BrowserWindow
let mainMenu: Electron.Menu

// Path of the file to open specified at startup
let openFilePath: string | null = null

const ipc = new Ipc()

const manageHostCore =
  !isSquirrelStartup && app.isPackaged && process.platform === "win32"
let hostManager: HostCoreManager | null = null
let hostStatus: HostStatus = manageHostCore
  ? { state: "starting", message: "Host Core 正在启动…" }
  : {
      state: "external",
      message: "开发模式：Host Core 由外部进程启动",
    }
let useCustomProtocol = false
let quitInProgress = false

const updateHostStatus = (status: HostStatus): void => {
  hostStatus = status
  log.info(
    "electron:host-status",
    status.state,
    status.message,
    status.hostVersion ?? "",
    status.detail ?? "",
  )
  if (mainWindow && !mainWindow.isDestroyed()) {
    ipc.send("onHostStatus", status)
  }
}

const hostDirectories = (): HostDirectories => ({
  projectsDir:
    process.env.HORNET_HOST_PROJECTS_DIR ||
    path.join(app.getPath("documents"), "Hornet Projects"),
  inboxDir:
    process.env.HORNET_HOST_INBOX_DIR ||
    path.join(app.getPath("userData"), "host", "inbox"),
  materialsDir:
    process.env.HORNET_HOST_MATERIALS_DIR ||
    path.join(app.getPath("userData"), "host", "out"),
  logDir:
    process.env.HORNET_HOST_LOG_DIR ||
    path.join(app.getPath("userData"), "host", "logs"),
})

const startHostCore = async (): Promise<void> => {
  if (!manageHostCore || hostManager) {
    return
  }

  const hostCoreDir = path.join(process.resourcesPath, "host-core")
  const executablePath = path.join(hostCoreDir, "HornetHostCore.exe")
  if (
    !existsSync(executablePath) ||
    !existsSync(path.join(hostCoreDir, "_internal"))
  ) {
    updateHostStatus({
      state: "failed",
      message: "Host Core 文件缺失",
      detail: `未找到打包的 Host Core：${hostCoreDir}`,
    })
    return
  }

  hostManager = new HostCoreManager({
    executablePath,
    ...hostDirectories(),
    onStatus: updateHostStatus,
  })
  try {
    await hostManager.start()
  } catch (error) {
    log.error("electron:host-start", error)
    await hostManager.stop().catch(() => {})
    updateHostStatus({
      state: "failed",
      message: "Host Core 启动失败",
      detail: error instanceof Error ? error.message : String(error),
    })
  }
}

if (manageHostCore) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_PROTOCOL,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
      },
    },
  ])
}

function updateMainMenu() {
  mainMenu = Menu.buildFromTemplate(
    menuTemplate({
      onClickNew: () => ipc.send("onNewFile"),
      onClickOpen: async () => ipc.send("onClickOpenFile"),
      onClickSave: () => ipc.send("onSaveFile"),
      onClickSaveAs: () => ipc.send("onSaveFileAs"),
      onClickExportWav: () => ipc.send("onExportWav"),
      onClickExportMp3: () => ipc.send("onExportMp3"),
      onClickUndo: () => ipc.send("onUndo"),
      onClickRedo: () => ipc.send("onRedo"),
      onClickCut: () => ipc.send("onCut"),
      onClickCopy: () => ipc.send("onCopy"),
      onClickPaste: () => ipc.send("onPaste"),
      onClickDuplicate: () => ipc.send("onDuplicate"),
      onClickDelete: () => ipc.send("onDelete"),
      onClickSelectAll: () => ipc.send("onSelectAll"),
      onClickSelectNextNote: () => ipc.send("onSelectNextNote"),
      onClickSelectPreviousNote: () => ipc.send("onSelectPreviousNote"),
      onClickTransposeUpOctave: () => ipc.send("onTransposeUpOctave"),
      onClickTransposeDownOctave: () => ipc.send("onTransposeDownOctave"),
      onClickTranspose: () => ipc.send("onTranspose"),
      onClickQuantize: () => ipc.send("onQuantize"),
      onClickVelocity: () => ipc.send("onVelocity"),
      onClickSetting: () => ipc.send("onOpenSetting"),
      onClickHelp: () => ipc.send("onOpenHelp"),
    }),
  )
  Menu.setApplicationMenu(mainMenu)
}

registerIpcMain({
  getMainWindow() {
    return mainWindow
  },
  onReady() {
    if (openFilePath !== null) {
      onOpenFile(openFilePath)
      openFilePath = null
    }
  },
  onMainWindowClose() {
    mainWindow.destroy()
  },
  getHostStatus: () => hostStatus,
})

const createWindow = (): void => {
  const mainWindowState = windowStateKeeper({
    defaultWidth: 960,
    defaultHeight: 720,
  })

  // Create the browser window.
  mainWindow = new BrowserWindow({
    x: mainWindowState.x,
    y: mainWindowState.y,
    width: mainWindowState.width,
    height: mainWindowState.height,
    title: `Hornet v${app.getVersion()}`,
    titleBarStyle: isMas ? "hidden" : "default",
    trafficLightPosition: { x: 10, y: 17 },
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      preload: path.join(__dirname, "preload.js"),
    },
  })

  mainWindowState.manage(mainWindow)

  // and load the index.html of the app.
  if (!app.isPackaged) {
    mainWindow.loadURL("http://localhost:3000/edit")
    mainWindow.webContents.openDevTools()
  } else if (useCustomProtocol) {
    mainWindow.loadURL(APP_ENTRY_URL)
  } else {
    mainWindow.loadFile(
      path.join(__dirname, "..", "dist_renderer", "edit.html"),
    )
  }

  ipc.mainWindow = mainWindow

  updateMainMenu()

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http")) {
      shell.openExternal(url)
    }
    return { action: "deny" }
  })

  onDropFileOnAppIcon = (filePath) => {
    ipc.send("onOpenFile", { filePath })
  }

  onOpenFile = (filePath) => {
    ipc.send("onOpenFile", { filePath })
  }

  log.info("electron:event:createWindow", "Window created")
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on("ready", async () => {
  log.info("electron:event:ready")
  if (isSquirrelStartup) {
    app.quit()
    return
  }
  if (manageHostCore) {
    await startHostCore()
    try {
      protocol.handle(
        APP_PROTOCOL,
        createAppProtocolHandler({
          rendererRoot: path.join(__dirname, "..", "dist_renderer"),
          hostBridge: createHostBridge({
            getBridgeConnection: () =>
              hostManager?.getBridgeConnection() ?? null,
            getStatus: () => hostStatus,
          }),
        }),
      )
      useCustomProtocol = true
    } catch (error) {
      log.error("electron:host-protocol", error)
      updateHostStatus({
        state: "failed",
        message: "Host Core 本地桥接不可用",
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
  createWindow()
})

app.on("before-quit", (event) => {
  if (!hostManager) {
    return
  }
  if (hostStatus.state === "stopped") {
    return
  }
  event.preventDefault()
  if (quitInProgress) {
    return
  }
  quitInProgress = true
  log.info("electron:event:before-quit", "Stopping Host Core")
  void hostManager
    .stop()
    .catch((error) => {
      log.error("electron:host-stop", error)
    })
    .finally(() => {
      app.quit()
    })
})

process.once("exit", () => {
  hostManager?.killNow()
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on("window-all-closed", () => {
  log.info("electron:event:window-all-closed")
  if (process.platform !== "darwin") {
    app.quit()
  }
})

app.on("activate", () => {
  log.info("electron:event:activate")
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})

if (process.platform === "darwin" && !isMas) {
  const additionalData = { filePath: getArgument() }
  type AdditionalData = typeof additionalData
  const gotTheLock = app.requestSingleInstanceLock(additionalData)

  if (!gotTheLock) {
    log.info("electron:event:quit", "Another instance is running")
    app.quit()
  } else {
    log.info("electron:event:ready", "Registering second-instance event")
    app.on(
      "second-instance",
      (_event, _argv, _workingDirectory, additionalData) => {
        const { filePath } = additionalData as AdditionalData
        if (filePath !== null) {
          onDropFileOnAppIcon(filePath)
        }
      },
    )
  }
}

app.on("open-file", (event, filePath) => {
  log.info("electron:event:open-file", filePath)
  event.preventDefault()
  if (mainWindow) {
    onOpenFile(filePath)
  } else {
    openFilePath = filePath
  }
})

app.on("browser-window-focus", (_event, window) => {
  log.info("electron:event:browser-window-focus")
  const defaultMenu = Menu.buildFromTemplate(defaultMenuTemplate)
  Menu.setApplicationMenu(window === mainWindow ? mainMenu : defaultMenu)
})

log.info("electron:event:app-ready")
