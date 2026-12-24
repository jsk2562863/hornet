import type { TrackEvent } from "../../event/TrackEvent";
import type { TrackEventsMutator } from "./type";
export declare const removeEvent: (id: number) => TrackEventsMutator;
export declare const updateEvent: <T extends TrackEvent>(id: number, obj: Partial<T>) => TrackEventsMutator<T | null>;
export declare const addEvent: <T extends TrackEvent>(e: Omit<T, "id"> & {
    subtype?: string;
}) => TrackEventsMutator<T>;
