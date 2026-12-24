import type { TrackEventStore } from "@signal-app/core";
import type { TempoItem } from "../entities";
export declare const addTempoItem: (item: Omit<TempoItem, "id">) => (context: TrackEventStore) => TempoItem;
export declare const addTempoItems: (items: readonly Omit<TempoItem, "id">[]) => (context: TrackEventStore) => readonly TempoItem[];
export declare const updateTempoItem: (item: TempoItem) => (context: TrackEventStore) => void;
export declare const updateTempoItems: (items: readonly TempoItem[]) => (context: TrackEventStore) => void;
