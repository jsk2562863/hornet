import type { NoteEvent } from "../event";
export type NoteTransform = (note: NoteEvent) => NoteEvent;
export declare const transposeNote: (deltaPitch: number) => NoteTransform;
export interface BatchUpdateOperation {
    readonly type: "set" | "add" | "multiply";
    readonly value: number;
}
export declare const batchUpdateNoteVelocity: (operation: BatchUpdateOperation) => NoteTransform;
