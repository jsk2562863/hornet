import { type TrackEventStore, type NoteEvent as TrackNoteEvent } from "@signal-app/core";
import type { NoteEvent } from "./entities";
import type { PianoRollMutationContext } from "./mutations";
import type { PianoRollQueryContext } from "./queries";
export declare class TrackNoteMapper implements PianoRollQueryContext, PianoRollMutationContext {
    private readonly track;
    constructor(track: TrackEventStore);
    getNoteById: (id: number) => (Omit<{
        type: "channel";
        subtype: "note";
        duration: number;
        noteNumber: number;
        velocity: number;
    }, "channel" | "deltaTime"> & import("@signal-app/core").TickProvider & {
        id: number;
        isRecording?: boolean;
    }) | undefined;
    getAllNotes: () => TrackNoteEvent[];
    addNote: (note: Omit<NoteEvent, "id">) => TrackNoteEvent;
    removeNote: (id: number) => void;
    updateNote: (update: Partial<NoteEvent> & {
        id: number;
    }) => NoteEvent;
}
