import type { NoteOffEvent, NoteOnEvent } from "midifile-ts";
import type { NoteEvent, TickProvider } from "../entities";
/**

  assemble noteOn and noteOff to single note event to append duration

 */
export declare function assemble<T extends object>(events: (T | TickNoteOffEvent | TickNoteOnEvent)[]): (T | NoteEvent)[];
export type TickNoteOnEvent = Omit<NoteOnEvent, "channel" | "deltaTime"> & TickProvider;
export type TickNoteOffEvent = Omit<NoteOffEvent, "channel" | "deltaTime"> & TickProvider;
export declare function deassemble<T extends object>(e: T | NoteEvent): (T | TickNoteOnEvent | TickNoteOffEvent)[];
