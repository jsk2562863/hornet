import { type TrackEventStore } from "@signal-app/core";
export declare const updateVelocitiesInRange: (selectedNoteIds: readonly number[], // if empty, apply to all notes
startTick: number, startValue: number, endTick: number, endValue: number) => (events: TrackEventStore) => void;
