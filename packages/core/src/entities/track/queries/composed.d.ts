import type { TrackEvent } from "../../event/TrackEvent";
import type { TrackEventsQuery } from "./type";
export declare const getEventsByIds: (ids: readonly number[]) => TrackEventsQuery<readonly TrackEvent[]>;
