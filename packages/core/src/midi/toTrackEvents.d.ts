import type { AnyEvent } from "midifile-ts";
import { type AnyEventFeature, type DeltaTimeProvider, type TickProvider, type TrackEvent } from "../entities";
import type { DistributiveOmit } from "../types";
export declare function addTick<T extends DeltaTimeProvider>(events: T[]): (DistributiveOmit<T, "deltaTime"> & TickProvider)[];
export declare const isSupportedEvent: (e: AnyEventFeature) => boolean;
export declare function toTrackEvents(events: AnyEvent[]): TrackEvent[];
export declare function tickedEventsToTrackEvents(events: (DistributiveOmit<AnyEvent, "deltaTime"> & TickProvider)[]): TrackEvent[];
