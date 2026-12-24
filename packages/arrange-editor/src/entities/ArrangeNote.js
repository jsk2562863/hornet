import { isNoteEvent, } from "@signal-app/core";
export const getArrangeNotesInTrack = (trackId, trackIndex) => (track) => track
    .getEvents()
    .filter(isNoteEvent)
    .map((event) => ({
    id: event.id,
    tick: event.tick,
    duration: event.duration,
    noteNumber: event.noteNumber,
    velocity: event.velocity,
    event,
    trackId,
    trackIndex,
}));
//# sourceMappingURL=ArrangeNote.js.map