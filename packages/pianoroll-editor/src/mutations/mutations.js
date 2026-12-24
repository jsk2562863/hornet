import { isNotUndefined, map } from "@signal-app/core";
import { flow } from "lodash";
import { duplicatedNotes, quantizeNote, toId, transposeNote, } from "../entities";
import { getNotesByIds } from "../queries";
export const updateNotes = (editor) => (notes) => notes.map(editor.updateNote);
export const addNotes = (editor) => (notes) => notes.map(editor.addNote).filter(isNotUndefined);
export const transposeNotes = (noteIds, deltaPitch) => (editor) => flow(getNotesByIds(noteIds), map(transposeNote(deltaPitch)), updateNotes(editor))(editor);
export const cloneNotes = (noteIds) => (editor) => flow(getNotesByIds(noteIds), map(editor.addNote), map(toId))(editor);
// duplicate notes with an optional deltaTick
// if deltaTick is 0, duplicate to the right of the selected notes
export const duplicateNotes = (noteIds, initialDeltaTick) => {
    return (editor) => {
        const selectedNotes = getNotesByIds(noteIds)(editor);
        const { notes, deltaTick } = duplicatedNotes(selectedNotes, initialDeltaTick);
        const addedNoteIds = addNotes(editor)(notes).map(toId);
        return { addedNoteIds, deltaTick };
    };
};
export const removeNotes = (noteIds) => (editor) => noteIds.forEach((id) => editor.removeNote(id));
export const quantizeNotes = (noteIds, quantizeRound) => (editor) => flow(getNotesByIds(noteIds), map(quantizeNote(quantizeRound)), updateNotes(editor))(editor);
//# sourceMappingURL=mutations.js.map