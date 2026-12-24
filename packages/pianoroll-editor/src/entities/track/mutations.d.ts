import type { NoteEvent, TrackEventStore } from "@signal-app/core";
export declare const addNote: (note: Omit<NoteEvent, "id">) => (track: TrackEventStore) => NoteEvent;
export declare const updateNote: (id: number, update: Partial<NoteEvent>) => (track: TrackEventStore) => NoteEvent | null;
