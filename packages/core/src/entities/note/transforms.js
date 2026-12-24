import { clamp } from "lodash";
import { NoteNumber } from "../unit";
export const transposeNote = (deltaPitch) => (note) => ({
    ...note,
    noteNumber: NoteNumber.clamp(note.noteNumber + deltaPitch),
});
const applyOperation = (operation, value) => {
    switch (operation.type) {
        case "set":
            return operation.value;
        case "add":
            return value + operation.value;
        case "multiply":
            return value * operation.value;
    }
};
export const batchUpdateNoteVelocity = (operation) => (note) => ({
    ...note,
    velocity: clamp(Math.floor(applyOperation(operation, note.velocity)), 1, 127),
});
//# sourceMappingURL=transforms.js.map