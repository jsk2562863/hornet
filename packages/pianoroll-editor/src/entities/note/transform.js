import { NoteNumber } from "@signal-app/core";
export const moveEvent = (deltaTick) => (event) => ({
    ...event,
    tick: event.tick + deltaTick,
});
export const quantizeNote = (quantizeRound) => (note) => ({
    ...note,
    tick: quantizeRound(note.tick),
});
export const transposeNote = (deltaPitch) => (note) => ({
    ...note,
    noteNumber: NoteNumber.clamp(note.noteNumber + deltaPitch),
});
export const sortedNotes = (notes) => [...notes].sort((a, b) => {
    if (a.tick < b.tick) {
        return -1;
    }
    if (a.tick > b.tick) {
        return 1;
    }
    if (a.noteNumber < b.noteNumber) {
        return -1;
    }
    if (a.noteNumber > b.noteNumber) {
        return 1;
    }
    return 0;
});
//# sourceMappingURL=transform.js.map