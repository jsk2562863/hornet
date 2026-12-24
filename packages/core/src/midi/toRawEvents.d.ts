import type { AnyEvent } from "midifile-ts";
import { type DeltaTimeProvider, type TickProvider, type TrackEvent } from "../entities";
export declare function addDeltaTime<T extends TickProvider>(events: T[]): (T & DeltaTimeProvider)[];
export declare function toRawEvents(events: readonly TrackEvent[]): AnyEvent[];
