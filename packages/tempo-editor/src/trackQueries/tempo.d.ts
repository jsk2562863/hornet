import { type TrackEventStore } from "@signal-app/core";
import type { TempoItem } from "../entities";
export declare const getTempoItems: (events: TrackEventStore) => readonly TempoItem[];
export declare const getTempoItemById: (id: number) => (events: TrackEventStore) => TempoItem | undefined;
