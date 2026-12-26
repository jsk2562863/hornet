import { afterEach, describe, expect, it, vi } from "vitest"
import RootStore from "./RootStore"

const { loadDefaultSoundFont } = vi.hoisted(() => ({
  loadDefaultSoundFont: vi.fn(),
}))

vi.mock("../services/loadSoundFont", () => ({
  loadDefaultSoundFont,
}))

describe("RootStore metronome initialization", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    loadDefaultSoundFont.mockReset()
  })

  it("does not reject editor initialization when the metronome SoundFont fails", async () => {
    loadDefaultSoundFont.mockRejectedValue(new Error("metronome unavailable"))
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const setup = vi.fn().mockResolvedValue(undefined)
    const autoConnect = vi.fn()
    const root = Object.create(RootStore.prototype) as RootStore
    const internal = root as unknown as {
      synth: { setup: () => Promise<void> }
      metronomeSynth: { loadSoundFont: () => Promise<void> }
      bluetoothMIDIDeviceStore: { autoConnect: () => void }
    }
    internal.synth = { setup }
    internal.metronomeSynth = { loadSoundFont: vi.fn() }
    internal.bluetoothMIDIDeviceStore = { autoConnect }

    await expect(root.init()).resolves.toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(setup).toHaveBeenCalledTimes(1)
    expect(autoConnect).toHaveBeenCalledTimes(1)
    expect(loadDefaultSoundFont).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalled()
  })
})
