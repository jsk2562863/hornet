import type { ProgramChangeEvent } from "midifile-ts";
import type { TrackEventOf } from "../../event/TrackEvent";
import type { TrackEventsMutator } from "./type";
export declare const setProgramNumberAt: (tick: number, programNumber: number) => TrackEventsMutator<TrackEventOf<ProgramChangeEvent> | null>;
export declare const insertProgramChangeAt: (tick: number, programNumber: number) => TrackEventsMutator<TrackEventOf<ProgramChangeEvent>>;
export declare const setProgramNumberById: (eventId: number, programNumber: number) => TrackEventsMutator<TrackEventOf<ProgramChangeEvent> | null>;
