import { closedRange, interpolate, Range } from "@signal-app/core";
import { max, min } from "lodash";
import { moveTempoItem } from "../entities/tempo/transform";
import { getItemsByIds } from "../queries/items";
const createOrUpdateItems = (items) => (editor) => {
    const existingByTick = new Map();
    editor.getItems().forEach((item) => {
        const existing = existingByTick.get(item.tick) ?? [];
        existing.push(item);
        existingByTick.set(item.tick, existing);
    });
    const updates = [];
    const additions = [];
    const result = [];
    items.forEach((item) => {
        const existing = existingByTick.get(item.tick);
        if (existing === undefined) {
            additions.push(item);
            return;
        }
        const updated = existing.map((current) => ({ ...current, bpm: item.bpm }));
        updates.push(...updated);
        result.push(updated[0]);
    });
    updates.forEach((item) => editor.updateItem(item));
    return [
        ...result,
        ...additions
            .map((item) => editor.addItem(item))
            .filter((item) => item !== undefined),
    ];
};
export const removeItems = (ids) => (editor) => {
    ids.forEach((id) => editor.removeItem(id));
};
export const duplicateItems = (ids) => (editor) => {
    const selected = getItemsByIds(ids)(editor);
    const deltaTick = selected.length === 0
        ? 0
        : (max(selected.map((item) => item.tick)) ?? 0) -
            (min(selected.map((item) => item.tick)) ?? 0);
    return createOrUpdateItems(selected.map((item) => ({
        tick: Math.max(0, Math.floor(item.tick + deltaTick)),
        bpm: item.bpm,
    })))(editor).map((item) => item.id);
};
export const pasteItemsAtPosition = (data, tick) => createOrUpdateItems(data.items.map(({ id: _, ...item }) => ({
    ...item,
    tick: Math.max(0, Math.floor(item.tick + tick)),
})));
export const moveItems = (ids, deltaTick, deltaValue, maxBPM) => (editor) => {
    const updates = getItemsByIds(ids)(editor).map(moveTempoItem(deltaTick, deltaValue, maxBPM));
    updates.forEach((item) => editor.updateItem(item));
};
export const removeRedundantItems = (ids) => (editor) => {
    const sourceIdByTick = new Map();
    getItemsByIds(ids)(editor).forEach((item) => {
        if (!sourceIdByTick.has(item.tick)) {
            sourceIdByTick.set(item.tick, item.id);
        }
    });
    const idsToRemove = editor.getItems().flatMap((item) => {
        const sourceId = sourceIdByTick.get(item.tick);
        return sourceId === undefined || sourceId === item.id ? [] : [item.id];
    });
    idsToRemove.forEach((id) => editor.removeItem(id));
};
export const createOrUpdateItem = (tick, bpm) => createOrUpdateItems([{ tick: Math.max(0, Math.floor(tick)), bpm }]);
export const updateItemsInRange = (from, to, quantizeFloor, quantizeUnit) => (editor) => {
    // `from` may be to the right of `to` (a right-to-left drag)
    const [startTick, endTick] = Range.fromUnordered(from.tick, to.tick);
    const quantizedStartTick = quantizeFloor(Math.max(0, startTick));
    const quantizedEndTick = quantizeFloor(Math.max(0, endTick));
    const eventUpdateStartTick = Math.min(startTick, quantizedStartTick);
    const eventUpdateEndTick = Math.max(endTick, quantizedEndTick);
    const idsToRemove = editor
        .getItems()
        .flatMap((item) => item.tick === from.tick ||
        item.tick < eventUpdateStartTick ||
        item.tick > eventUpdateEndTick
        ? []
        : [item.id]);
    idsToRemove.forEach((id) => editor.removeItem(id));
    const ticks = closedRange(quantizedStartTick, quantizedEndTick, quantizeUnit);
    const getBpm = interpolate({ tick: from.tick, value: from.bpm }, { tick: to.tick, value: to.bpm });
    createOrUpdateItems(ticks.map((tick) => ({ tick, bpm: getBpm(tick) })))(editor);
};
export const setBpm = (id, bpm) => (editor) => {
    const item = editor.getById(id);
    if (item !== undefined) {
        editor.updateItem({ ...item, bpm });
    }
};
//# sourceMappingURL=composed.js.map