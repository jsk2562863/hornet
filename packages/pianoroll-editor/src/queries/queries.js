import { filter, isNotUndefined, map } from "@signal-app/core";
import { flow } from "lodash";
import { filterNotesInSelection, findNeighborNote, toId, } from "../entities";
export const getNotesByIds = (ids) => (editor) => ids.map(editor.getNoteById).filter(isNotUndefined);
export const getNeighborNote = (deltaIndex, selectedNoteIds) => (editor) => {
    const selectedNotes = getNotesByIds(selectedNoteIds)(editor);
    const allNotes = editor.getAllNotes();
    return findNeighborNote(deltaIndex, selectedNotes, allNotes);
};
export const getAllNoteIds = () => (editor) => editor.getAllNotes().map(toId);
const getNotesInSelection = (selection) => (editor) => flow(editor.getAllNotes, filter(filterNotesInSelection(selection)))();
export const getNoteIdsInSelection = (selection) => flow(getNotesInSelection(selection), map(toId));
//# sourceMappingURL=queries.js.map