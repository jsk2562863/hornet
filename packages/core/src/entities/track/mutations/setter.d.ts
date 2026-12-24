import type { TrackColor } from "../TrackColor";
import type { TrackEventsMutator } from "./type";
export declare const setTempo: (bpm: number, tick: number) => TrackEventsMutator;
export declare const setName: (text: string) => TrackEventsMutator;
export declare const setColor: (color: TrackColor | null) => TrackEventsMutator;
