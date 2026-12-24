import { type NoteEvent } from "../entities";
import type { PianoRollEditorMutator, PianoRollMutationContext } from "./type";
export declare const updateNotes: (editor: PianoRollMutationContext) => (notes: readonly NoteEvent[]) => NoteEvent[];
export declare const addNotes: (editor: PianoRollMutationContext) => (notes: readonly Omit<NoteEvent, "id">[]) => readonly NoteEvent[];
export declare const transposeNotes: (noteIds: readonly number[], deltaPitch: number) => PianoRollEditorMutator;
export declare const cloneNotes: (noteIds: readonly number[]) => PianoRollEditorMutator<readonly number[]>;
export declare const duplicateNotes: (noteIds: readonly number[], initialDeltaTick: number) => PianoRollEditorMutator<{
    addedNoteIds: number[];
    deltaTick: number;
}>;
export declare const removeNotes: (noteIds: readonly number[]) => PianoRollEditorMutator;
export declare const quantizeNotes: (noteIds: readonly number[], quantizeRound: (tick: number) => number) => PianoRollEditorMutator<readonly NoteEvent[]>;
