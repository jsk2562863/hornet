import { Measure, type Track } from "@signal-app/core";
import type { Unsubscribe } from "@signal-app/observable";
import type { TimeSignatureItem } from "./entities";
export interface MeasureProvider {
    measures: readonly Measure[];
    timebase: number;
}
export declare class SongRulerEditor {
    private readonly song;
    private readonly conductorTrack;
    constructor(song: MeasureProvider, conductorTrack: Track);
    getTimeSignatures: () => readonly TimeSignatureItem[];
    getMeasureStartTick: (tick: number) => number;
    hasTimeSignatureAt: (tick: number) => boolean;
    addTimeSignature: (tick: number, numerator: number, denominator: number) => TimeSignatureItem | null;
    updateTimeSignature: (id: number, numerator: number, denominator: number) => void;
    removeTimeSignatures: (ids: readonly number[]) => void;
    observeTimeSignatures: (listener: () => void) => Unsubscribe;
}
