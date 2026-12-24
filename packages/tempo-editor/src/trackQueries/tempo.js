import { isSetTempoEvent, } from "@signal-app/core";
import { setTempoEventToTempoItem } from "../entities/tempo/transform";
const getSetTempoEvents = (events) => events.getEvents().filter(isSetTempoEvent);
export const getTempoItems = (events) => getSetTempoEvents(events).map(setTempoEventToTempoItem);
export const getTempoItemById = (id) => (events) => {
    const event = events.getEventById(id);
    if (event === undefined || !isSetTempoEvent(event)) {
        return undefined;
    }
    return setTempoEventToTempoItem(event);
};
//# sourceMappingURL=tempo.js.map