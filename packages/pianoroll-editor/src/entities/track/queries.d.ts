import { type NoteEvent, type TrackEventStore } from "@signal-app/core";
export declare const getAllNotes: () => (track: TrackEventStore) => NoteEvent[];
export declare const getNoteById: (id: number) => (track: TrackEventStore) => NoteEvent | undefined;
