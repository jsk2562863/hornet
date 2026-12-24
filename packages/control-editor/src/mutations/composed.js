import { closedRange, interpolate, Range, } from "@signal-app/core";
import { max, min } from "lodash";
import { moveControlItem } from "../entities/transform";
import { ValueEventType } from "../entities/ValueEventType";
import { getItemsByIds } from "../queries/items";
export const removeItems = (ids) => (editor) => {
    ids.forEach((id) => editor.removeItem(id));
};
export const moveItems = (ids, deltaTick, deltaValue, maxValue) => (editor) => {
    const items = getItemsByIds(ids)(editor);
    items
        .map(moveControlItem(deltaTick, deltaValue, maxValue))
        .forEach((item) => editor.updateItem(item));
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
export const duplicateItems = (ids) => (editor) => {
    const selected = getItemsByIds(ids)(editor);
    const deltaTick = selected.length === 0
        ? 0
        : (max(selected.map((item) => item.tick)) ?? 0) -
            (min(selected.map((item) => item.tick)) ?? 0);
    return selected
        .map((item) => editor.addItem({
        tick: Math.max(0, Math.floor(item.tick + deltaTick)),
        value: item.value,
    }))
        .filter((item) => item !== undefined)
        .map((item) => item.id);
};
export const createOrUpdateItemValue = (selectedItemIds, value, tick) => (editor) => {
    const items = getItemsByIds(selectedItemIds)(editor);
    if (items.length > 0) {
        items.forEach((item) => editor.updateItem({ ...item, value }));
    }
    else {
        editor.addItem({ tick: Math.max(0, Math.floor(tick)), value });
    }
};
export const updateItemsInRangeWithEasing = (from, to, quantizeFloor, quantizeUnit, easing) => (editor) => {
    // `from` may be to the right of `to` (a right-to-left drag)
    const [startTick, endTick] = Range.fromUnordered(from.tick, to.tick);
    const quantizedStartTick = quantizeFloor(Math.max(0, startTick));
    const quantizedEndTick = quantizeFloor(Math.max(0, endTick));
    const getValue = interpolate(from, to, easing);
    const updateStartTick = Math.min(startTick, quantizedStartTick);
    const updateEndTick = Math.max(endTick, quantizedEndTick);
    const idsToRemove = editor
        .getItems()
        .filter((item) => item.tick !== from.tick &&
        item.tick >= updateStartTick &&
        item.tick <= updateEndTick)
        .map((item) => item.id);
    idsToRemove.forEach((id) => editor.removeItem(id));
    closedRange(quantizedStartTick, quantizedEndTick, quantizeUnit).forEach((tick) => {
        editor.addItem({ tick, value: getValue(tick) });
    });
};
export const updateItemsInRange = (from, to, quantizeFloor, quantizeUnit) => updateItemsInRangeWithEasing(from, to, quantizeFloor, quantizeUnit, (t) => t);
export const pasteItemsAtPosition = (data, position) => (editor) => {
    // pitchBend and controller values live in different ranges (and
    // different controllers mean different things), so refuse to paste
    // data copied from a different ValueEventType.
    if (!ValueEventType.equals(data.valueEventType, editor.type)) {
        return;
    }
    data.events.forEach((item) => {
        editor.addItem({
            tick: Math.max(0, item.tick + position),
            value: item.value,
        });
    });
};
//# sourceMappingURL=composed.js.map