import type { ClipboardData } from "../entities/clipboardTypes";
import type { TempoEditorMutator } from "./type";
export declare const removeItems: (ids: readonly number[]) => TempoEditorMutator<void>;
export declare const duplicateItems: (ids: readonly number[]) => TempoEditorMutator<readonly number[]>;
export declare const pasteItemsAtPosition: (data: ClipboardData, tick: number) => TempoEditorMutator<void>;
export declare const moveItems: (ids: readonly number[], deltaTick: number, deltaValue: number, maxBPM: number) => TempoEditorMutator<void>;
export declare const removeRedundantItems: (ids: readonly number[]) => TempoEditorMutator<void>;
export declare const createOrUpdateItem: (tick: number, bpm: number) => TempoEditorMutator<void>;
type TempoPoint = {
    tick: number;
    bpm: number;
};
export declare const updateItemsInRange: (from: TempoPoint, to: TempoPoint, quantizeFloor: (tick: number) => number, quantizeUnit: number) => TempoEditorMutator<void>;
export declare const setBpm: (id: number, bpm: number) => TempoEditorMutator<void>;
export {};
