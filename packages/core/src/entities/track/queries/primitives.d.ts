import type { TrackEvent } from "../../event/TrackEvent";
import type { TrackEventsQuery } from "./type";
export declare const getEventById: (id: number) => TrackEventsQuery<TrackEvent | undefined>;
export declare const getAll: () => TrackEventsQuery<readonly TrackEvent[]>;
