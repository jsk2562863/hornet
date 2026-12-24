import { isNoteEvent, } from "@signal-app/core";
export const getAllNotes = () => (track) => track.getEvents().filter(isNoteEvent);
export const getNoteById = (id) => (track) => {
    const event = track.getEventById(id);
    if (event && isNoteEvent(event)) {
        return event;
    }
    return undefined;
};
//# sourceMappingURL=queries.js.map