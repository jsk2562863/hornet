import { Range } from "@signal-app/core";
import type { PianoNotesClipboardData } from "../clipboardTypes";
import type { NotePoint } from "../NotePoint";
import type { NoteSelection } from "../NoteSelection";
import type { NoteEvent } from "./NoteEvent";
export declare const getNotesDuration: (notes: readonly {
    tick: number;
    duration: number;
}[]) => number;
export declare const isNoteInRange: (tickRange: Range, noteNumberRange: Range) => (note: NoteEvent) => boolean;
export declare const toNotesClipboardData: (startTick?: number) => (notes: readonly NoteEvent[]) => PianoNotesClipboardData | null;
export declare const toId: <T extends {
    id: number;
}>(item: T) => number;
export declare const duplicatedNotes: (selectedNotes: readonly NoteEvent[], initialDeltaTick: number) => {
    notes: NoteEvent[];
    deltaTick: number;
};
export declare const findNeighborNote: (deltaIndex: number, selectedNotes: readonly NoteEvent[], allNotes: readonly NoteEvent[]) => NoteEvent | null;
export declare const filterNotesInSelection: (selection: NoteSelection) => (note: NoteEvent) => boolean;
export declare const toDraggablePosition: (position: "left" | "center" | "right") => (note: NoteEvent) => NotePoint;
export declare const toDraggableArea: (note: NoteEvent, selectedNotes: readonly NoteEvent[], position: "left" | "center" | "right", minLength?: number) => {
    tickRange: Range;
    noteNumberRange: Range;
} | null;
