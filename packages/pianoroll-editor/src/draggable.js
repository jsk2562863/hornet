import { flatMap } from "@signal-app/core";
import { flow } from "lodash";
import { toDraggableArea, toDraggablePosition, } from "./entities";
import { getNotesByIds } from "./queries";
export const draggedNote = (position, draggablePosition) => (note) => {
    switch (draggablePosition) {
        case "center": {
            return { ...note, ...position };
        }
        case "left": {
            return {
                ...note,
                tick: position.tick,
                duration: note.duration + note.tick - position.tick,
            };
        }
        case "right": {
            return {
                ...note,
                duration: position.tick - note.tick,
            };
        }
    }
};
const toNullable = (a) => a ?? null;
// queries
export const getDraggablePosition = (noteId, position) => (editor) => flow(editor.getNoteById, toNullable, flatMap(toDraggablePosition(position)))(noteId);
export const getDraggableArea = (noteId, selectedNoteIds, position, minLength = 0) => (editor) => {
    const note = editor.getNoteById(noteId);
    if (note === undefined) {
        return null;
    }
    const notes = getNotesByIds(selectedNoteIds)(editor);
    return toDraggableArea(note, notes, position, minLength);
};
// mutations
export const dragNote = (position, noteId, draggablePosition) => (editor) => flow(editor.getNoteById, toNullable, flatMap(draggedNote(position, draggablePosition)), flatMap(editor.updateNote))(noteId);
//# sourceMappingURL=draggable.js.map