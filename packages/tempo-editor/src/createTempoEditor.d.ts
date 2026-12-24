import type { Track } from "@signal-app/core";
export declare const createTempoEditor: (conductorTrack: Track) => {
    observeItems: (listener: () => void) => import("@signal-app/observable").Unsubscribe;
    listItems: () => readonly import("./entities").TempoItem[];
    getItemsByIds: (ids: readonly number[]) => readonly import("./entities").TempoItem[];
    getEventIdsInRange: (range: import("@signal-app/core").Range) => readonly number[];
    getItemsClipboardData: (ids: readonly number[]) => {
        type: "tempo_events";
        items: {
            id: number;
            tick: number;
            bpm: number;
        }[];
    } | null;
    removeItems: (ids: readonly number[]) => void;
    duplicateItems: (ids: readonly number[]) => readonly number[];
    pasteItemsAtPosition: (data: {
        type: "tempo_events";
        items: {
            id: number;
            tick: number;
            bpm: number;
        }[];
    }, tick: number) => void;
    moveItems: (ids: readonly number[], deltaTick: number, deltaValue: number, maxBPM: number) => void;
    removeRedundantItems: (ids: readonly number[]) => void;
    createOrUpdateItem: (tick: number, bpm: number) => void;
    updateItemsInRange: (from: {
        tick: number;
        bpm: number;
    }, to: {
        tick: number;
        bpm: number;
    }, quantizeFloor: (tick: number) => number, quantizeUnit: number) => void;
    setBpm: (id: number, bpm: number) => void;
};
