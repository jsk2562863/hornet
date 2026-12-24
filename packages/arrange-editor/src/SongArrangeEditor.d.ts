import type { Song, TrackEvent } from "@signal-app/core";
import { type Unsubscribe } from "@signal-app/observable";
import { type ArrangeNote } from "./entities/ArrangeNote";
export declare class SongArrangeEditor {
    private readonly song;
    constructor(song: Song);
    private get tracks();
    transaction: <R>(fn: () => R) => R;
    get trackCount(): number;
    getEvents: (trackIndex: number) => readonly TrackEvent[];
    getEventById: (trackIndex: number, id: number) => TrackEvent | undefined;
    getArrangeNotes: () => readonly ArrangeNote[];
    addEvent: (trackIndex: number, event: Omit<TrackEvent, "id">) => TrackEvent | undefined;
    removeEvent: (trackIndex: number, id: number) => void;
    updateEvent: (trackIndex: number, id: number, update: Partial<TrackEvent>) => void;
    observeTrackCount: (listener: () => void) => Unsubscribe;
    observeItems: (listener: () => void) => Unsubscribe;
}
