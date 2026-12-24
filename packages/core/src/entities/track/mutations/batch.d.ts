import { type BatchUpdateOperation } from "../../note";
import type { TrackEventStore } from "../TrackEventStore";
export declare const batchUpdateNotesVelocity: (events: TrackEventStore) => (noteIds: readonly number[], operation: BatchUpdateOperation) => void;
