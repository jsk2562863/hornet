import type { AnyChannelEvent } from "midifile-ts";
import type { TrackEvent } from "../event/TrackEvent";
import type { Track, TrackId } from "../track/Track";
type CollectableEvent = AnyChannelEvent & {
    tick: number;
    trackId: TrackId;
};
type CollectableEventOf<T extends AnyChannelEvent> = T & {
    tick: number;
    trackId: TrackId;
};
export declare const convertTrackEvents: (events: readonly TrackEvent[], channel: number | undefined, trackId: TrackId) => CollectableEventOf<AnyChannelEvent>[];
export declare const collectAllEvents: (tracks: readonly Track[]) => CollectableEvent[];
export {};
