import type { TrackEvent, TrackEventStore } from "@signal-app/core";
export declare const getEventsByIdsOrAll: (ids: readonly number[]) => (track: TrackEventStore) => readonly TrackEvent[];
