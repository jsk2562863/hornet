import { MaxNoteNumber } from "../../helpers/constants";
export var NoteNumber;
(function (NoteNumber) {
    NoteNumber.clamp = (noteNumber) => Math.min(MaxNoteNumber, Math.max(0, noteNumber));
    NoteNumber.isValid = (noteNumber) => noteNumber >= 0 && noteNumber <= MaxNoteNumber;
})(NoteNumber || (NoteNumber = {}));
//# sourceMappingURL=NoteNumber.js.map