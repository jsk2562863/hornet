import { IndexedDBStorage } from "../data/IndexedDBStorage";
import { isRunningInElectron } from "../helpers/platform";
const DEFAULT_SOUND_FONT_ID = -999; // Use negative number to avoid conflict with user saved soundfonts
// Resolved on first use rather than at module load, so importing core does
// not touch `navigator`.
const getDefaultSoundFont = () => isRunningInElectron()
    ? {
        id: DEFAULT_SOUND_FONT_ID,
        type: "file",
        path: "./assets/soundfonts/A320U.sf2",
        name: "A320U.sf2 (Signal Factory Sound)",
    }
    : {
        id: DEFAULT_SOUND_FONT_ID,
        type: "remote",
        name: "A320U.sf2 (Signal Factory Sound)",
        url: "https://cdn.jsdelivr.net/gh/ryohey/signal@4569a31/public/A320U.sf2",
    };
export const defaultSoundFontId = DEFAULT_SOUND_FONT_ID;
export class SoundFontRepository {
    storage = new IndexedDBStorage("soundfonts", 1);
    async init() {
        await this.storage.init();
    }
    async list() {
        const list = await this.storage.list();
        const savedFiles = Object.keys(list).map((id) => ({
            ...list[Number(id)],
            id: Number(id),
        }));
        return [getDefaultSoundFont(), ...savedFiles];
    }
    async getItem(id) {
        if (id === DEFAULT_SOUND_FONT_ID) {
            return getDefaultSoundFont();
        }
        return await this.storage.load(id);
    }
    async save(item, metadata) {
        await this.storage.save(item, metadata);
    }
    async saveMany(items) {
        await this.storage.saveMany(items);
    }
    async remove(id) {
        await this.storage.delete(id);
    }
    async removeScanned(scanPaths) {
        const list = await this.storage.list();
        const ids = Object.entries(list)
            .filter(([, f]) => f.scanPath !== undefined && scanPaths.includes(f.scanPath))
            .map(([id]) => Number(id));
        await this.storage.deleteMany(ids);
    }
}
//# sourceMappingURL=SoundFontRepository.js.map