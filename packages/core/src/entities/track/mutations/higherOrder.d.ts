import type { TrackEventsMutator } from "./type";
export declare const combineMutators: <T>(...mutators: readonly TrackEventsMutator<T>[]) => TrackEventsMutator<T[]>;
