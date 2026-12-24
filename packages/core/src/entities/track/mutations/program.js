import { programChangeMidiEvent } from "../../../midi";
import { findProgramChangeEventAtOrBefore } from "../queries/program";
import { updateOrAdd } from "./composed";
import { addEvent, updateEvent } from "./primitives";
export const setProgramNumberAt = (tick, programNumber) => updateOrAdd(findProgramChangeEventAtOrBefore(tick), {
    ...programChangeMidiEvent(0, 0, programNumber),
    tick: 0,
});
export const insertProgramChangeAt = (tick, programNumber) => addEvent({
    ...programChangeMidiEvent(0, 0, programNumber),
    tick,
});
export const setProgramNumberById = (eventId, programNumber) => updateEvent(eventId, {
    value: programNumber,
});
//# sourceMappingURL=program.js.map