import type { ProgramChangeEvent } from "midifile-ts";
import type { TrackEvent, TrackEventOf } from "../../event/TrackEvent";
import type { TrackEventsQuery } from "./type";
export declare const findProgramChangeEventAtOrBefore: (tick: number) => (events: readonly TrackEvent[]) => TrackEventOf<ProgramChangeEvent> | undefined;
export declare const getProgramChangeEventAtOrBefore: (tick: number) => TrackEventsQuery<TrackEventOf<ProgramChangeEvent> | undefined>;
export declare const hasProgramChangeEventAfter: (tick: number) => TrackEventsQuery<boolean>;
