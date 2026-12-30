require("dotenv").config()

const fs = require("fs")
const path = require("path")
const packageJson = require("./package.json")

const platformArgument = process.argv.find(
  (argument) => argument === "--platform" || argument.startsWith("--platform="),
)
const platform =
  platformArgument === "--platform"
    ? process.argv[process.argv.indexOf(platformArgument) + 1]
    : platformArgument?.split("=")[1]
const targetPlatform = platform || process.platform
const buildIdentifier = process.env.HORNET_BUILD_ID?.trim()

const packagerConfig = {
  appCategoryType: "public.app-category.music",
  buildVersion: process.env.BUILD_VERSION,
  icon: "./icons/icon",
  ignore: [
    "^/.gitignore",
    "^/src",
    "^/README.md",
    "^/tsconfig.json",
    "^/tsconfig.preload.json",
    "^/node_modules",
    "^/scripts",
    "^/out",
    "^/rollup.config.js",
    "^/forge.config.js",
    "^/entitlements.plist",
    "^/entitlements.child.plist",
    "^/nodemon.json",
    "^/icons",
    "^/assets/soundfonts/A320U",
    "^/.env",
    "^/appx_assets",
    "^/appxmanifest.xml",
    "^/appxmanifest-template.xml",
    "^/host-core",
    "^/test",
    "^/dist-host-core-test",
    "^/tsconfig.host-core-test.json",
  ],
  overwrite: true,
  prune: false,
  osxUniversal: {
    x64ArchFiles: "*_mac",
  },
  extendInfo: {
    CFBundleDocumentTypes: [
      {
        CFBundleTypeExtensions: ["mid"],
        CFBundleTypeName: "MIDI File",
        CFBundleTypeRole: "Editor",
        LSHandlerRank: "Owner",
      },
    ],
    LSMultipleInstancesProhibited: true,
  },
}

if (process.env.HORNET_ELECTRON_ZIP_DIR) {
  packagerConfig.electronZipDir = path.resolve(
    process.env.HORNET_ELECTRON_ZIP_DIR,
  )
}

if (targetPlatform === "win32") {
  const hostCoreDir = path.resolve(__dirname, "host-core")
  const hostCoreExe = path.join(hostCoreDir, "HornetHostCore.exe")
  const hostCoreInternal = path.join(hostCoreDir, "_internal")
  if (!fs.existsSync(hostCoreExe) || !fs.existsSync(hostCoreInternal)) {
    throw new Error(
      "Host Core is not staged for Windows packaging. Run `npm run prepare-host-core:win` from electron/ before packaging.",
    )
  }
  packagerConfig.extraResource = [hostCoreDir]
}

switch (platform) {
  case "darwin":
    packagerConfig.platform = "darwin"
    packagerConfig.appBundleId = "app.hornet.editor.dev"
    packagerConfig.osxSign = {
      platform: "darwin",
      identity: process.env.APPLE_DEVELOPER_CERTIFICATE_NAME,
      preEmbedProvisioningProfile: true,
      provisioningProfile: process.env.APPLE_PROVISIONING_PROFILE,
      optionsForFile: (filePath) => {
        const entitlements = filePath.includes(".app/")
          ? "entitlements.child.plist"
          : "entitlements.plist"
        return {
          hardenedRuntime: false,
          entitlements,
        }
      },
    }
    break
  case "mas":
    packagerConfig.platform = "mas"
    packagerConfig.appBundleId = "app.hornet.editor"
    packagerConfig.osxSign = {
      platform: "mas",
      identity: process.env.APPLE_DISTRIBUTION_CERTIFICATE_NAME,
      preEmbedProvisioningProfile: true,
      provisioningProfile: process.env.APPLE_PROVISIONING_PROFILE,
      optionsForFile: (filePath) => {
        const entitlements = filePath.includes(".app/")
          ? "entitlements.child.plist"
          : "entitlements.plist"
        return {
          hardenedRuntime: false,
          entitlements,
        }
      },
    }
    break
}

module.exports = {
  buildIdentifier: buildIdentifier || undefined,
  packagerConfig,
  makers: [
    {
      name: "@electron-forge/maker-pkg",
      config: {
        identity: process.env.APPLE_INSTALLER_CERTIFICATE_NAME,
      },
    },
    {
      name: "@electron-forge/maker-appx",
      config: {
        publisher: process.env.WINDOWS_PUBLISHER,
        devCert: process.env.WINDOWS_CERTIFICATE_NAME,
        certPass: process.env.WINDOWS_CERTIFICATE_PASSWORD,
        publisherDisplayName: process.env.WINDOWS_PUBLISHER_DISPLAY_NAME,
        packageDescription: "Hornet audio and MIDI workbench",
        manifest: "./appxmanifest.xml",
        assets: "./appx_assets",
        makePri: true, // https://github.com/electron-userland/electron-windows-store/issues/93
      },
    },
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        name: "Hornet",
        authors: "Hornet contributors",
        // Squirrel uses the package description as Setup.exe's ProductName.
        description: "Hornet",
        iconUrl:
          "https://raw.githubusercontent.com/jsk2562863/hornet/main/electron/icons/icon.ico",
        setupIcon: path.join(__dirname, "icons", "icon.ico"),
        setupExe: `Hornet-Setup-${packageJson.version}.exe`,
        noMsi: true,
        vendorDirectory: path.join(__dirname, ".cache", "squirrel", "vendor"),
      },
    },
  ],
}
