import { isNoteEvent, } from "@signal-app/core";
export class TrackNoteMapper {
    track;
    constructor(track) {
        this.track = track;
    }
    // query
    getNoteById = (id) => {
        const event = this.track.getEventById(id);
        if (event && isNoteEvent(event)) {
            return event;
        }
        return undefined;
    };
    getAllNotes = () => this.track.getEvents().filter(isNoteEvent);
    // mutation
    addNote = (note) => this.track.addEvent({
        ...note,
        type: "channel",
        subtype: "note",
    });
    removeNote = (id) => this.track.removeEvent(id);
    updateNote = (update) => this.track.updateEvent(update.id, update);
}
//# sourceMappingURL=TrackNoteMapper.js.map