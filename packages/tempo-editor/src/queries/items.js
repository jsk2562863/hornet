import { Range } from "@signal-app/core";
export const getItemsByIds = (ids) => (editor) => ids
    .map((id) => editor.getById(id))
    .filter((item) => item !== undefined);
export const getEventIdsInRange = (range) => (editor) => {
    return editor
        .getItems()
        .filter((item) => Range.contains(range, item.tick))
        .map((item) => item.id);
};
export const getItemsClipboardData = (ids) => (editor) => {
    const selected = ids
        .map((id) => editor.getById(id))
        .filter((item) => item !== undefined);
    if (selected.length === 0) {
        return null;
    }
    const minTick = Math.min(...selected.map((item) => item.tick));
    return {
        type: "tempo_events",
        items: selected.map((item) => ({
            ...item,
            tick: item.tick - minTick,
        })),
    };
};
//# sourceMappingURL=items.js.map