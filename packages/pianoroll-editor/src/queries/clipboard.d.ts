import { type PianoNotesClipboardData } from "../entities";
import type { PianoRollEditorQuery } from "./type";
export declare const getNotesClipboardData: (noteIds: readonly number[], startTick?: number) => PianoRollEditorQuery<PianoNotesClipboardData | null>;
