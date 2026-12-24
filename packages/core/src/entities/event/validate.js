import { isNumber } from "lodash";
export const validateMidiEvent = (e) => {
    Object.values(e).forEach((v) => {
        if (isNumber(v)) {
            if (!Number.isInteger(v)) {
                console.warn("non integer is not allowed in MIDI", e, v);
            }
            if (v < 0) {
                console.warn("minus value is not allowed in MIDI", e, v);
            }
        }
    });
};
//# sourceMappingURL=validate.js.map