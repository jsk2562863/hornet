import { afterEach, describe, expect, it, vi } from "vitest"
import {
  defaultSoundFontId,
  SoundFontRepository,
} from "./SoundFontRepository"

const defaultSoundFont = {
  id: defaultSoundFontId,
  type: "remote",
  name: "MS Basic.sf3 (MuseScore)",
  url: "/assets/soundfonts/MS-Basic.sf3",
}

describe("SoundFontRepository default SoundFont", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("uses the bundled MS Basic URL in the browser", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0" })

    const repository = new SoundFontRepository()

    await expect(repository.getItem(defaultSoundFontId)).resolves.toEqual(
      defaultSoundFont,
    )
  })

  it("uses the packaged renderer copy in a packaged Electron app", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Electron/31.0" })
    vi.stubGlobal("window", { location: { protocol: "file:" } })

    const repository = new SoundFontRepository()

    await expect(repository.getItem(defaultSoundFontId)).resolves.toEqual({
      id: defaultSoundFontId,
      type: "file",
      name: "MS Basic.sf3 (MuseScore)",
      path: "./dist_renderer/assets/soundfonts/MS-Basic.sf3",
    })
  })
})
