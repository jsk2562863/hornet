import { type Range } from "@signal-app/core";
import { type NoteEvent, type NoteTransform } from "./entities";
import type { NotePoint } from "./entities/NotePoint";
import type { PianoRollEditorMutator } from "./mutations";
import { type PianoRollEditorQuery } from "./queries";
export declare const draggedNote: (position: NotePoint, draggablePosition: "left" | "right" | "center") => NoteTransform;
export declare const getDraggablePosition: (noteId: number, position: "left" | "center" | "right") => PianoRollEditorQuery<NotePoint | null>;
export declare const getDraggableArea: (noteId: number, selectedNoteIds: readonly number[], position: "left" | "center" | "right", minLength?: number) => PianoRollEditorQuery<{
    tickRange: Range;
    noteNumberRange: Range;
} | null>;
export declare const dragNote: (position: {
    tick: number;
    noteNumber: number;
}, noteId: number, draggablePosition: "left" | "right" | "center") => PianoRollEditorMutator<NoteEvent | null>;
