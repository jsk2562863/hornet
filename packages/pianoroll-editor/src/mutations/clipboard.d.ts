import { type NoteEvent, type PianoNotesClipboardData } from "../entities";
import type { PianoRollEditorMutator } from "./type";
export declare const addClipboardNotes: (data: PianoNotesClipboardData, tick: number) => PianoRollEditorMutator<readonly NoteEvent[]>;
