import type { Metadata, SoundFontFile, SoundFontItem } from "../entities/soundFont/SoundFont";
export declare const defaultSoundFontId = -999;
export declare class SoundFontRepository {
    private readonly storage;
    init(): Promise<void>;
    list(): Promise<readonly SoundFontFile[]>;
    getItem(id: number): Promise<SoundFontItem | null>;
    save(item: SoundFontItem, metadata: Metadata): Promise<void>;
    saveMany(items: {
        data: SoundFontItem;
        metadata: Metadata;
    }[]): Promise<void>;
    remove(id: number): Promise<void>;
    removeScanned(scanPaths: readonly string[]): Promise<void>;
}
