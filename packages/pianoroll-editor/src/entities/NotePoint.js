import { NoteNumber } from "@signal-app/core";
export var NotePoint;
(function (NotePoint) {
    NotePoint.clamp = (point) => ({
        tick: Math.max(0, point.tick),
        noteNumber: NoteNumber.clamp(point.noteNumber),
    });
    function equals(a, b) {
        return a.tick === b.tick && a.noteNumber === b.noteNumber;
    }
    NotePoint.equals = equals;
    function sub(a, b) {
        return {
            tick: a.tick - b.tick,
            noteNumber: a.noteNumber - b.noteNumber,
        };
    }
    NotePoint.sub = sub;
    function add(a, b) {
        return {
            tick: a.tick + b.tick,
            noteNumber: a.noteNumber + b.noteNumber,
        };
    }
    NotePoint.add = add;
})(NotePoint || (NotePoint = {}));
//# sourceMappingURL=NotePoint.js.map