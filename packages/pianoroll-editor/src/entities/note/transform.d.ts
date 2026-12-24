import type { NoteEvent } from "./NoteEvent";
export declare const moveEvent: (deltaTick: number) => (event: NoteEvent) => NoteEvent;
export type NoteTransform = (note: NoteEvent) => NoteEvent;
export declare const quantizeNote: (quantizeRound: (tick: number) => number) => NoteTransform;
export declare const transposeNote: (deltaPitch: number) => NoteTransform;
export declare const sortedNotes: (notes: readonly NoteEvent[]) => readonly NoteEvent[];
