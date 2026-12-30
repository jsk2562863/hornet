#!/usr/bin/env node

const crypto = require("crypto")
const fs = require("fs")
const path = require("path")

const electronDir = path.resolve(__dirname, "..")
const cacheDir = path.join(electronDir, ".cache", "squirrel")
const vendorDir = path.join(cacheDir, "vendor")
const vendorSource = path.join(
  path.dirname(require.resolve("electron-winstaller/package.json")),
  "vendor",
)

// electron-winstaller bundles NuGet 2.8, which fails while packing the 51 MB
// SoundFont included in Hornet's renderer output. Use a pinned modern NuGet
// for the Squirrel package while keeping the rest of the vendor tools intact.
const NUGET_VERSION = "8.0.1"
const NUGET_URL = `https://dist.nuget.org/win-x86-commandline/v${NUGET_VERSION}/nuget.exe`
const NUGET_SHA256 =
  "9d5477e6945035f9200391f20e42446590f8eab173a0fef5dd34c00e6f2e67b7"
const nugetCachePath = path.join(cacheDir, `nuget-${NUGET_VERSION}.exe`)

const fail = (message) => {
  console.error(`[squirrel-vendor] ${message}`)
  process.exit(1)
}

const sha256 = (filePath) =>
  crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex")

const downloadNuget = async () => {
  console.log(`[squirrel-vendor] Downloading NuGet ${NUGET_VERSION}…`)
  const response = await fetch(NUGET_URL)
  if (!response.ok) {
    throw new Error(`NuGet download failed with HTTP ${response.status}`)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  const digest = crypto.createHash("sha256").update(buffer).digest("hex")
  if (digest !== NUGET_SHA256) {
    throw new Error(`NuGet SHA-256 mismatch: expected ${NUGET_SHA256}, got ${digest}`)
  }
  fs.writeFileSync(nugetCachePath, buffer)
}

const main = async () => {
  if (!fs.existsSync(vendorSource)) {
    fail(`electron-winstaller vendor directory not found: ${vendorSource}`)
  }
  fs.mkdirSync(cacheDir, { recursive: true })

  const suppliedNuget = process.env.HORNET_NUGET_EXE?.trim()
  if (suppliedNuget) {
    if (!fs.existsSync(suppliedNuget)) {
      fail(`HORNET_NUGET_EXE does not exist: ${suppliedNuget}`)
    }
  } else if (fs.existsSync(nugetCachePath)) {
    if (sha256(nugetCachePath) !== NUGET_SHA256) {
      fail(`Cached NuGet failed its SHA-256 check: ${nugetCachePath}`)
    }
  } else {
    await downloadNuget()
  }

  fs.rmSync(vendorDir, { recursive: true, force: true })
  fs.cpSync(vendorSource, vendorDir, { recursive: true })

  for (const extension of [".exe", ".dll"]) {
    const selectedPath = path.join(vendorDir, `7z${extension}`)
    if (!fs.existsSync(selectedPath)) {
      const sourcePath = path.join(
        vendorDir,
        `7z-${process.arch}${extension}`,
      )
      if (!fs.existsSync(sourcePath)) {
        fail(`7-Zip ${process.arch} binary is missing: ${sourcePath}`)
      }
      fs.copyFileSync(sourcePath, selectedPath)
    }
  }

  fs.copyFileSync(
    suppliedNuget || nugetCachePath,
    path.join(vendorDir, "nuget.exe"),
  )
  console.log(`[squirrel-vendor] Ready: ${vendorDir}`)
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
