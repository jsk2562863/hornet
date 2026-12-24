import { isNoteEvent, } from "@signal-app/core";
import { updateVelocitiesLinear } from "../entities/note";
// update velocities of notes in the specified range using linear interpolation
export const updateVelocitiesInRange = (selectedNoteIds, // if empty, apply to all notes
startTick, startValue, endTick, endValue) => (events) => {
    const notes = (selectedNoteIds.length > 0
        ? events.getEventsByIds(selectedNoteIds)
        : events.getEvents()).filter(isNoteEvent);
    const updatedNotes = updateVelocitiesLinear(startTick, startValue, endTick, endValue)(notes);
    events.updateEvents(updatedNotes);
};
//# sourceMappingURL=note.js.map