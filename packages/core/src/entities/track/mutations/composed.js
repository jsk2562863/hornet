import { flow } from "lodash";
import { isNotUndefined } from "../../../helpers";
import { getRedundantEvents } from "../../event/selectors";
import { getAll } from "../queries";
import { combineMutators } from "./higherOrder";
import { addEvent, removeEvent, updateEvent } from "./primitives";
export const updateEvents = (updates) => combineMutators(...updates.flatMap((update) => update.id !== undefined ? [updateEvent(update.id, update)] : []));
export const addEvents = (newEvents) => combineMutators(...newEvents.map((event) => addEvent(event)).filter(isNotUndefined));
export const removeEvents = (ids) => combineMutators(...ids.map(removeEvent));
export const createOrUpdate = (newEvent) => (events) => {
    const redundantEvents = flow(getAll(), getRedundantEvents(newEvent))(events);
    if (redundantEvents.length > 0) {
        redundantEvents.forEach((event) => {
            updateEvent(event.id, { ...newEvent, id: event.id })(events);
        });
        return redundantEvents[0];
    }
    return addEvent(newEvent)(events);
};
export const updateOrAdd = (findEvent, newEvent) => (events) => {
    const event = flow(getAll(), findEvent)(events);
    if (event !== undefined) {
        const { tick: _tick, ...update } = newEvent;
        return updateEvent(event.id, update)(events);
    }
    return addEvent(newEvent)(events);
};
//# sourceMappingURL=composed.js.map