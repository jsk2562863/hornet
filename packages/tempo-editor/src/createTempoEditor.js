import { createOrUpdateItem, duplicateItems, moveItems, pasteItemsAtPosition, removeItems, removeRedundantItems, setBpm, updateItemsInRange, } from "./mutations";
import { getEventIdsInRange, getItemsByIds, getItemsClipboardData, } from "./queries";
import { TrackTempoEditor } from "./TrackTempoEditor";
export const createTempoEditor = (conductorTrack) => {
    const editor = new TrackTempoEditor(conductorTrack);
    const bindQuery = (fn) => (...args) => fn(...args)(editor);
    // Each mutation runs in a transaction so a composed mutation that touches
    // many items emits one change notification instead of one per item.
    const bindMutation = (fn) => (...args) => conductorTrack.transaction(() => fn(...args)(editor));
    return {
        observeItems: editor.observeItems,
        // queries
        listItems: editor.getItems,
        getItemsByIds: bindQuery(getItemsByIds),
        getEventIdsInRange: bindQuery(getEventIdsInRange),
        getItemsClipboardData: bindQuery(getItemsClipboardData),
        // mutations
        removeItems: bindMutation(removeItems),
        duplicateItems: bindMutation(duplicateItems),
        pasteItemsAtPosition: bindMutation(pasteItemsAtPosition),
        moveItems: bindMutation(moveItems),
        removeRedundantItems: bindMutation(removeRedundantItems),
        createOrUpdateItem: bindMutation(createOrUpdateItem),
        updateItemsInRange: bindMutation(updateItemsInRange),
        setBpm: bindMutation(setBpm),
    };
};
//# sourceMappingURL=createTempoEditor.js.map