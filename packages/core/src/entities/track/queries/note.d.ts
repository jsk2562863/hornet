import { type NoteEvent } from "../../event";
import type { TrackEventsQuery } from "./type";
export declare const getNotesByIds: (ids: readonly number[]) => TrackEventsQuery<readonly NoteEvent[]>;
