import { type NoteEvent, type NoteSelection } from "../entities";
import type { PianoRollEditorQuery } from "./type";
export declare const getNotesByIds: (ids: readonly number[]) => PianoRollEditorQuery<readonly NoteEvent[]>;
export declare const getNeighborNote: (deltaIndex: number, selectedNoteIds: readonly number[]) => PianoRollEditorQuery<NoteEvent | null>;
export declare const getAllNoteIds: () => PianoRollEditorQuery<readonly number[]>;
export declare const getNoteIdsInSelection: (selection: NoteSelection) => PianoRollEditorQuery<readonly number[]>;
