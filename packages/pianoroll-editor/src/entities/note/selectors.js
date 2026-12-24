import { MaxNoteNumber, Range } from "@signal-app/core";
import { max, maxBy, min, minBy } from "lodash";
import { moveEvent, sortedNotes } from "./transform";
export const getNotesDuration = (notes) => {
    const minTick = minBy(notes, (n) => n.tick)?.tick ?? 0;
    const maxTick = maxBy(notes, (n) => n.tick + n.duration)?.tick ?? 0;
    return maxTick - minTick;
};
export const isNoteInRange = (tickRange, noteNumberRange) => (note) => Range.intersects(tickRange, Range.fromLength(note.tick, note.duration)) &&
    Range.intersects(noteNumberRange, 
    // Note pitch corresponds to the lower edge of the 1-semitone-high note area.
    Range.create(note.noteNumber - 1, note.noteNumber));
export const toNotesClipboardData = (startTick) => (notes) => {
    const minTick = startTick ?? min(notes.map((e) => e.tick));
    if (minTick === undefined) {
        return null;
    }
    return {
        type: "piano_notes",
        notes: notes.map((e) => ({ ...e, tick: e.tick - minTick })),
    };
};
export const toId = (item) => item.id;
export const duplicatedNotes = (selectedNotes, initialDeltaTick) => {
    const deltaTick = initialDeltaTick === 0 ? getNotesDuration(selectedNotes) : initialDeltaTick;
    const notes = selectedNotes.map(moveEvent(deltaTick));
    return {
        notes,
        deltaTick,
    };
};
export const findNeighborNote = (deltaIndex, selectedNotes, allNotes) => {
    if (selectedNotes.length === 0) {
        return null;
    }
    const firstNote = sortedNotes(selectedNotes)[0];
    const notes = sortedNotes(allNotes);
    const currentIndex = notes.findIndex((n) => n.id === firstNote.id);
    const nextNote = notes[currentIndex + deltaIndex];
    return nextNote ?? null;
};
export const filterNotesInSelection = (selection) => {
    const tickRange = Range.create(selection.fromTick, selection.toTick);
    const noteNumberRange = Range.create(selection.toNoteNumber, selection.fromNoteNumber);
    return isNoteInRange(tickRange, noteNumberRange);
};
export const toDraggablePosition = (position) => (note) => {
    switch (position) {
        case "center":
            return note;
        case "left":
            return note;
        case "right":
            return {
                tick: note.tick + note.duration,
                noteNumber: note.noteNumber,
            };
    }
};
export const toDraggableArea = (note, selectedNotes, position, minLength = 0) => {
    const minTick = min(selectedNotes.map((n) => n.tick)) ?? 0;
    const tickLowerBound = note.tick - minTick;
    switch (position) {
        case "center": {
            const maxNoteNumber = max(selectedNotes.map((n) => n.noteNumber)) ?? 0;
            const minNoteNumber = min(selectedNotes.map((n) => n.noteNumber)) ?? 0;
            const noteNumberLowerBound = note.noteNumber - minNoteNumber;
            const noteNumberUpperBound = MaxNoteNumber - (maxNoteNumber - note.noteNumber);
            return {
                tickRange: Range.create(tickLowerBound, Infinity),
                noteNumberRange: Range.create(noteNumberLowerBound, noteNumberUpperBound),
            };
        }
        case "left":
            return {
                tickRange: Range.create(tickLowerBound, note.tick + note.duration - minLength),
                noteNumberRange: Range.point(note.noteNumber), // allow to move only vertically
            };
        case "right":
            return {
                tickRange: Range.create(note.tick + minLength, Infinity),
                noteNumberRange: Range.point(note.noteNumber), // allow to move only vertically
            };
    }
};
//# sourceMappingURL=selectors.js.map