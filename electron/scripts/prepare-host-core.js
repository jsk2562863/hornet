#!/usr/bin/env node

const fs = require("fs")
const path = require("path")

const electronDir = path.resolve(__dirname, "..")
const destinationDir = path.join(electronDir, "host-core")

const platformArgument = process.argv.find(
  (argument) => argument === "--platform" || argument.startsWith("--platform="),
)
const requestedPlatform =
  platformArgument === "--platform"
    ? process.argv[process.argv.indexOf(platformArgument) + 1]
    : platformArgument?.split("=")[1]
const targetPlatform = requestedPlatform || process.platform

const fail = (message) => {
  console.error(`[host-core] ${message}`)
  process.exit(1)
}

if (targetPlatform !== "win32") {
  console.log(`[host-core] Skipping Host Core staging for ${targetPlatform}.`)
  process.exit(0)
}

const hasHostCoreFiles = (directory) => {
  try {
    return (
      fs.statSync(path.join(directory, "HornetHostCore.exe")).isFile() &&
      fs.statSync(path.join(directory, "_internal")).isDirectory()
    )
  } catch {
    return false
  }
}

const explicitDirectory = process.env.HORNET_HOST_CORE_DIR?.trim()
if (!explicitDirectory) {
  fail(
    "HORNET_HOST_CORE_DIR is not set. Set it to the extracted hornet-host-core-<version>-windows-x64 directory from the companion Host Core repository.",
  )
}

const sourceDir = path.resolve(explicitDirectory)
if (!hasHostCoreFiles(sourceDir)) {
  fail(
    `HORNET_HOST_CORE_DIR does not contain HornetHostCore.exe and _internal: ${sourceDir}`,
  )
}

fs.rmSync(destinationDir, { recursive: true, force: true })
fs.mkdirSync(destinationDir, { recursive: true })
fs.copyFileSync(
  path.join(sourceDir, "HornetHostCore.exe"),
  path.join(destinationDir, "HornetHostCore.exe"),
)
fs.cpSync(
  path.join(sourceDir, "_internal"),
  path.join(destinationDir, "_internal"),
  { recursive: true },
)

console.log(`[host-core] Staged ${sourceDir}`)
console.log(`[host-core] Destination ${destinationDir}`)
