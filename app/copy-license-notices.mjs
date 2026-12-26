import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const appRoot = path.dirname(fileURLToPath(import.meta.url))
const repositoryRoot = path.resolve(appRoot, "..")
const licenseRoot = path.join(appRoot, "dist", "licenses")
const licenseTextRoot = path.join(licenseRoot, "third_party", "licenses")

rmSync(licenseRoot, { recursive: true, force: true })
mkdirSync(licenseTextRoot, { recursive: true })

const copyFile = (source, target) => {
  const destination = path.join(licenseRoot, target)
  mkdirSync(path.dirname(destination), { recursive: true })
  copyFileSync(path.join(repositoryRoot, source), destination)
}

copyFile("THIRD_PARTY_NOTICES.md", "THIRD_PARTY_NOTICES.md")
copyFile("ASSET_INVENTORY.md", "ASSET_INVENTORY.md")
copyFile("LICENSE", "LICENSE")
copyFile(
  "app/public/assets/soundfonts/MS Basic_License.md",
  "app/public/assets/soundfonts/MS Basic_License.md",
)
copyFile(
  "scripts/font-atlas/index.html",
  "scripts/font-atlas/index.html",
)
copyFile(
  "scripts/font-atlas/RobotoMono-Light.ttf",
  "scripts/font-atlas/RobotoMono-Light.ttf",
)
cpSync(
  path.join(repositoryRoot, "third_party", "licenses"),
  licenseTextRoot,
  { recursive: true },
)

const licenseFiles = readdirSync(licenseTextRoot, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
  .sort()

const licenseLinks = licenseFiles
  .map(
    (name) =>
      `        <li><a href="third_party/licenses/${encodeURIComponent(name)}">${name}</a></li>`,
  )
  .join("\n")

const index = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Hornet Third-Party Notices</title>
  </head>
  <body>
    <h1>Hornet Third-Party Notices</h1>
    <p>These notices and license texts accompany this Hornet distribution.</p>
    <ul>
      <li><a href="THIRD_PARTY_NOTICES.md">Third-party notices</a></li>
      <li><a href="ASSET_INVENTORY.md">Asset and license inventory</a></li>
      <li><a href="LICENSE">Hornet project license (MIT)</a></li>
      <li><a href="../assets/soundfonts/MS%20Basic_License.md">MuseScore Basic 0.2 license and acknowledgements</a></li>
    </ul>
    <h2>License texts</h2>
    <ul>
${licenseLinks}
    </ul>
  </body>
</html>
`

writeFileSync(path.join(licenseRoot, "index.html"), index)
