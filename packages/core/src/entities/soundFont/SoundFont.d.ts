interface LocalSoundFont {
    type: "local";
    data: ArrayBuffer;
}
interface RemoteSoundFont {
    type: "remote";
    url: string;
}
interface FileSoundFont {
    type: "file";
    path: string;
}
export interface Metadata {
    name: string;
    scanPath?: string;
}
export type SoundFontFile = Metadata & {
    id: number;
};
export type SoundFontItem = LocalSoundFont | RemoteSoundFont | FileSoundFont;
export {};
