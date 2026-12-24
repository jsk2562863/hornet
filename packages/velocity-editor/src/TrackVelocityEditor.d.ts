import { type Range, type Track } from "@signal-app/core";
import type { Unsubscribe } from "@signal-app/observable";
import type { VelocityItem } from "./entities/VelocityItem";
export declare class TrackVelocityEditor {
    private readonly track;
    constructor(track: Track);
    getNotesInRange: (range: Range) => readonly VelocityItem[];
    observeItems: (listener: () => void) => Unsubscribe;
    setVelocity: (noteIds: readonly number[], velocity: number) => void;
    updateVelocityInRange: (noteIds: readonly number[], startTick: number, startValue: number, endTick: number, endValue: number) => void;
}
