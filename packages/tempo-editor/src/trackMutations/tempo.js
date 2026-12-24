import { setTempoEventToTempoItem, tempoItemToSetTempoEvent, } from "../entities/tempo/transform";
export const addTempoItem = (item) => (context) => {
    const event = tempoItemToSetTempoEvent({ id: 0, ...item });
    const addedEvent = context.addEvent(event);
    return setTempoEventToTempoItem(addedEvent);
};
export const addTempoItems = (items) => (context) => items.map((item) => addTempoItem(item)(context));
export const updateTempoItem = (item) => (context) => {
    context.updateEvent(item.id, tempoItemToSetTempoEvent(item));
};
export const updateTempoItems = (items) => (context) => {
    items.map((item) => updateTempoItem(item)(context));
};
//# sourceMappingURL=tempo.js.map