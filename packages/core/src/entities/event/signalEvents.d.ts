import type { SequencerSpecificEvent } from "midifile-ts";
import type { TrackColor } from "../track/TrackColor";
import type { TrackEvent, TrackEventOf } from "./TrackEvent";
type SignalEvent<T extends string> = TrackEventOf<{
    type: "channel";
    subtype: "signal";
    signalEventType: T;
}>;
export type SignalTrackColorEvent = SignalEvent<"trackColor"> & TrackColor;
export type AnySignalEvent = SignalTrackColorEvent;
type SignalEventValueOf<T extends AnySignalEvent> = Omit<T, "id" | "tick" | "type" | "subtype" | "signalEventType">;
export declare const isSignalEvent: (e: TrackEvent) => e is AnySignalEvent;
export declare const createSignalEvent: <T extends AnySignalEvent>(id: number, tick: number, signalEventType: T["signalEventType"], data: SignalEventValueOf<T>) => T;
export declare const isSignalTrackColorEvent: (e: TrackEvent) => e is SignalTrackColorEvent;
export declare const createSignalTrackColorEvent: (id: number, tick: number, data: SignalEventValueOf<SignalTrackColorEvent>) => SignalTrackColorEvent;
export declare const mapToSignalEvent: (e: TrackEventOf<SequencerSpecificEvent>) => AnySignalEvent | TrackEventOf<SequencerSpecificEvent>;
export declare const mapFromSignalEvent: (e: AnySignalEvent) => TrackEventOf<SequencerSpecificEvent>;
export {};
