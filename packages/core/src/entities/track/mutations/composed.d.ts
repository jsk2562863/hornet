import type { TrackEvent } from "../../event/TrackEvent";
import type { TrackEventsMutator } from "./type";
export declare const updateEvents: (updates: readonly Partial<TrackEvent>[]) => TrackEventsMutator;
export declare const addEvents: <T extends TrackEvent>(newEvents: readonly Omit<T, "id">[]) => TrackEventsMutator<T[]>;
export declare const removeEvents: (ids: readonly number[]) => TrackEventsMutator;
export declare const createOrUpdate: <T extends TrackEvent>(newEvent: Omit<T, "id"> & {
    subtype?: string;
    controllerType?: number;
}) => TrackEventsMutator<T>;
export declare const updateOrAdd: <T extends TrackEvent>(findEvent: (events: readonly TrackEvent[]) => T | undefined, newEvent: Omit<T, "id"> & {
    subtype?: string;
    tick?: number;
}) => TrackEventsMutator<T | null>;
