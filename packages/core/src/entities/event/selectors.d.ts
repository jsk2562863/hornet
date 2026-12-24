import { type SignalTrackColorEvent } from "./signalEvents";
import type { TrackEvent } from "./TrackEvent";
export declare const getLast: <T extends {
    tick: number;
}>(events: readonly T[]) => T | undefined;
export declare const isTickBefore: (tick: number) => <T extends {
    tick: number;
}>(e: T) => boolean;
export declare const getVolume: (tick: number) => (array: readonly TrackEvent[]) => (Omit<import("midifile-ts").ControllerEvent, "channel" | "deltaTime"> & import("./TrackEvent").TickProvider & {
    id: number;
    isRecording?: boolean;
}) | undefined;
export declare const getPan: (tick: number) => (array: readonly TrackEvent[]) => (Omit<import("midifile-ts").ControllerEvent, "channel" | "deltaTime"> & import("./TrackEvent").TickProvider & {
    id: number;
    isRecording?: boolean;
}) | undefined;
export declare const getTrackNameEvent: (array: readonly TrackEvent[]) => import("./TrackEvent").TrackEventOf<import("midifile-ts").TrackNameEvent> | undefined;
export declare const getTempoEvent: (tick: number) => (array: readonly TrackEvent[]) => (Omit<import("midifile-ts").SetTempoEvent, "channel" | "deltaTime"> & import("./TrackEvent").TickProvider & {
    id: number;
    isRecording?: boolean;
}) | undefined;
export declare const getTimeSignatureEvent: (tick: number) => (array: readonly TrackEvent[]) => (Omit<import("midifile-ts").TimeSignatureEvent, "channel" | "deltaTime"> & import("./TrackEvent").TickProvider & {
    id: number;
    isRecording?: boolean;
}) | undefined;
export declare const getProgramChangeEvent: (tick: number) => (array: readonly TrackEvent[]) => (Omit<import("midifile-ts").ProgramChangeEvent, "channel" | "deltaTime"> & import("./TrackEvent").TickProvider & {
    id: number;
    isRecording?: boolean;
}) | undefined;
export declare const getControllerEventWithType: (controllerType: number, tick: number) => (array: readonly TrackEvent[]) => (Omit<import("midifile-ts").ControllerEvent, "channel" | "deltaTime"> & import("./TrackEvent").TickProvider & {
    id: number;
    isRecording?: boolean;
}) | undefined;
export declare const getEndOfTrackEvent: (array: readonly TrackEvent[]) => import("./TrackEvent").TrackEventOf<import("midifile-ts").EndOfTrackEvent> | undefined;
export declare const getTempo: (tick: number) => (events: readonly TrackEvent[]) => number | undefined;
export declare const getColorEvent: (events: readonly TrackEvent[]) => SignalTrackColorEvent | undefined;
export declare const getStatusEvents: (tick: number) => (events: readonly TrackEvent[]) => (import("./TrackEvent").TrackEventOf<import("midifile-ts").ProgramChangeEvent> | import("./TrackEvent").TrackEventOf<import("midifile-ts").PitchBendEvent> | import("./TrackEvent").TrackEventOf<import("midifile-ts").SetTempoEvent> | import("./TrackEvent").TrackEventOf<import("midifile-ts").ControllerEvent>)[];
export declare const getMaxTick: (events: readonly TrackEvent[]) => number;
export declare const getRedundantEvents: <T extends TrackEvent>(event: Omit<T, "id"> & {
    subtype?: string;
    controllerType?: number;
}) => (events: readonly TrackEvent[]) => TrackEvent[];
export declare const getTickSpan: (events: readonly TrackEvent[]) => number;
