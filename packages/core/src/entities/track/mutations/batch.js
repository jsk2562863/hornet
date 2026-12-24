import { isNoteEvent } from "../../event";
import { batchUpdateNoteVelocity } from "../../note";
export const batchUpdateNotesVelocity = (events) => (noteIds, operation) => {
    const updates = events
        .getEventsByIds(noteIds)
        .filter(isNoteEvent)
        .map(batchUpdateNoteVelocity(operation));
    return events.updateEvents(updates);
};
//# sourceMappingURL=batch.js.map