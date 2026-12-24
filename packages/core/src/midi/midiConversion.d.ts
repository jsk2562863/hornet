import { type AnyEvent, type StreamSource } from "midifile-ts";
import { Song } from "../entities";
export declare const createConductorTrackIfNeeded: (tracks: AnyEvent[][]) => AnyEvent[][];
export declare function songFromMidi(data: StreamSource): Song;
export declare function songToMidiEvents(song: Song): AnyEvent[][];
export declare function songToMidi(song: Song): Uint8Array<ArrayBufferLike>;
