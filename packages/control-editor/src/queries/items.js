import { isEventInRange, isNotUndefined } from "@signal-app/core";
import { maxBy, min } from "lodash";
export const getItemsByIds = (ids) => (editor) => ids.map((id) => editor.getById(id)).filter(isNotUndefined);
export const getItemsClipboardData = (ids) => (editor) => {
    const items = getItemsByIds(ids)(editor);
    const minTick = min(items.map((item) => item.tick));
    if (minTick === undefined) {
        return null;
    }
    return {
        type: "control_events",
        valueEventType: editor.type,
        events: items.map((item) => ({ ...item, tick: item.tick - minTick })),
    };
};
export const getItemsInRangeWithPrevious = (tickRange) => (editor) => {
    const [tickStart] = tickRange;
    const items = editor.getItems();
    const itemsInRange = items.filter(isEventInRange(tickRange));
    const prevItem = maxBy(items.filter((item) => item.tick < tickStart), (item) => item.tick);
    return prevItem ? [prevItem, ...itemsInRange] : itemsInRange;
};
//# sourceMappingURL=items.js.map