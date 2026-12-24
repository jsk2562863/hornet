import { isEqual, omit } from "lodash";
import { isDevelopment } from "../../../helpers/isDevelopment";
import { validateMidiEvent } from "../../event/validate";
import { getEventById } from "../queries";
export const removeEvent = (id) => (events) => {
    events.remove(id);
};
export const updateEvent = (id, obj) => (events) => {
    const anObj = getEventById(id)(events);
    if (anObj === undefined) {
        console.warn(`unknown id: ${id}`);
        return null;
    }
    const newObj = { ...anObj, ...obj };
    if (isEqual(newObj, anObj)) {
        return null;
    }
    events.update(id, newObj);
    if (isDevelopment()) {
        validateMidiEvent(newObj);
    }
    return newObj;
};
export const addEvent = (e) => (events) => {
    if (!("tick" in e) || Number.isNaN(e.tick)) {
        throw new Error("invalid event is added");
    }
    if ("subtype" in e && e.subtype === "endOfTrack") {
        throw new Error("endOfTrack event is added");
    }
    const newEvent = events.create({
        ...omit(e, ["deltaTime", "channel"]),
    });
    if (isDevelopment()) {
        validateMidiEvent(newEvent);
    }
    return newEvent;
};
//# sourceMappingURL=primitives.js.map