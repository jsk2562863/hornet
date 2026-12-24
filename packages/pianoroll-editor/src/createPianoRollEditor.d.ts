import type { Song, TrackId } from "@signal-app/core";
import type { NoteEvent } from "./entities";
export declare const createPianoRollEditor: (song: Song, trackId: TrackId) => {
    transaction: <T>(func: (track: import("@signal-app/core").Track) => T) => T;
    getAllNoteIds: () => readonly number[];
    getDraggableArea: (noteId: number, selectedNoteIds: readonly number[], position: "left" | "right" | "center", minLength?: number | undefined) => {
        tickRange: import("@signal-app/core").Range;
        noteNumberRange: import("@signal-app/core").Range;
    } | null;
    getDraggablePosition: (noteId: number, position: "left" | "right" | "center") => import("./entities").NotePoint | null;
    getNeighborNote: (deltaIndex: number, selectedNoteIds: readonly number[]) => NoteEvent | null;
    getNoteIdsInSelection: (selection: import("./entities").NoteSelection) => readonly number[];
    getNotesByIds: (ids: readonly number[]) => readonly NoteEvent[];
    getNotesClipboardData: (noteIds: readonly number[], startTick?: number | undefined) => {
        type: "piano_notes";
        notes: any[];
    } | null;
    addNote: (note: Omit<NoteEvent, "id">) => import("@signal-app/core").NoteEvent;
    removeNote: (id: number) => void;
    updateNote: (update: Partial<NoteEvent> & {
        id: number;
    }) => NoteEvent;
    updateNotes: (notes: readonly NoteEvent[]) => NoteEvent[];
    addClipboardNotes: (data: {
        type: "piano_notes";
        notes: any[];
    }, tick: number) => readonly NoteEvent[];
    cloneNotes: (noteIds: readonly number[]) => readonly number[];
    dragNote: (position: {
        tick: number;
        noteNumber: number;
    }, noteId: number, draggablePosition: "left" | "right" | "center") => NoteEvent | null;
    duplicateNotes: (noteIds: readonly number[], initialDeltaTick: number) => {
        addedNoteIds: number[];
        deltaTick: number;
    };
    quantizeNotes: (noteIds: readonly number[], quantizeRound: (tick: number) => number) => readonly NoteEvent[];
    removeNotes: (noteIds: readonly number[]) => void;
    transposeNotes: (noteIds: readonly number[], deltaPitch: number) => void;
    batchUpdateNotesVelocity: (noteIds: readonly number[], operation: import("@signal-app/core").BatchUpdateOperation) => void;
};
