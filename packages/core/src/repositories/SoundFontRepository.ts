import { IndexedDBStorage } from "../data/IndexedDBStorage"
import type {
  Metadata,
  SoundFontFile,
  SoundFontItem,
} from "../entities/soundFont/SoundFont"
import { isRunningInElectron } from "../helpers/platform"

const DEFAULT_SOUND_FONT_ID = -999 // Use negative number to avoid conflict with user saved soundfonts
const DEFAULT_SOUND_FONT_NAME = "MS Basic.sf3 (MuseScore)"
const BUNDLED_SOUND_FONT_URL = "/assets/soundfonts/MS-Basic.sf3"
const BUNDLED_SOUND_FONT_ELECTRON_PATH =
  "./dist_renderer/assets/soundfonts/MS-Basic.sf3"

// Resolved on first use rather than at module load, so importing core does
// not touch browser globals.
const getDefaultSoundFont = (): SoundFontItem & Metadata & { id: number } => {
  // Packaged Electron loads the renderer from file://. The renderer bundle
  // contains the same public asset that Vite serves in development, so read
  // that copy through Electron instead of fetching a file URL.
  if (
    isRunningInElectron() &&
    typeof window !== "undefined" &&
    window.location.protocol === "file:"
  ) {
    return {
      id: DEFAULT_SOUND_FONT_ID,
      type: "file",
      path: BUNDLED_SOUND_FONT_ELECTRON_PATH,
      name: DEFAULT_SOUND_FONT_NAME,
    }
  }

  return {
    id: DEFAULT_SOUND_FONT_ID,
    type: "remote",
    name: DEFAULT_SOUND_FONT_NAME,
    url: BUNDLED_SOUND_FONT_URL,
  }
}

export const defaultSoundFontId = DEFAULT_SOUND_FONT_ID

export class SoundFontRepository {
  private readonly storage = new IndexedDBStorage<SoundFontItem, Metadata>(
    "soundfonts",
    1,
  )

  async init() {
    await this.storage.init()
  }

  async list(): Promise<readonly SoundFontFile[]> {
    const list = await this.storage.list()
    const savedFiles = Object.keys(list).map((id) => ({
      ...list[Number(id)],
      id: Number(id),
    }))
    return [getDefaultSoundFont(), ...savedFiles]
  }

  async getItem(id: number): Promise<SoundFontItem | null> {
    if (id === DEFAULT_SOUND_FONT_ID) {
      return getDefaultSoundFont()
    }
    return await this.storage.load(id)
  }

  async save(item: SoundFontItem, metadata: Metadata): Promise<void> {
    await this.storage.save(item, metadata)
  }

  async saveMany(
    items: { data: SoundFontItem; metadata: Metadata }[],
  ): Promise<void> {
    await this.storage.saveMany(items)
  }

  async remove(id: number): Promise<void> {
    await this.storage.delete(id)
  }

  async removeScanned(scanPaths: readonly string[]): Promise<void> {
    const list = await this.storage.list()
    const ids = Object.entries(list)
      .filter(
        ([, f]) => f.scanPath !== undefined && scanPaths.includes(f.scanPath),
      )
      .map(([id]) => Number(id))
    await this.storage.deleteMany(ids)
  }
}
