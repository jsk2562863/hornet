import { createOrUpdateItemValue, duplicateItems, moveItems, pasteItemsAtPosition, removeItems, removeRedundantItems, updateItemsInRange, updateItemsInRangeWithEasing, } from "./mutations";
import { getItemsByIds, getItemsClipboardData, getItemsInRangeWithPrevious, } from "./queries";
import { TrackControlEditor } from "./TrackControlEditor";
export const createControlEditor = (track, type) => {
    const editor = new TrackControlEditor(track, type);
    const bindQuery = (fn) => (...args) => fn(...args)(editor);
    // Each mutation runs in a transaction so a composed mutation that touches
    // many items emits one change notification instead of one per item.
    const bindMutation = (fn) => (...args) => track.transaction(() => fn(...args)(editor));
    return {
        type: editor.type,
        observeItems: editor.observeItems,
        createPreviewEvent: editor.createPreviewEvent,
        // queries
        getItemsByIds: bindQuery(getItemsByIds),
        getItemsClipboardData: bindQuery(getItemsClipboardData),
        getItemsInRangeWithPrevious: bindQuery(getItemsInRangeWithPrevious),
        // mutations
        addItem: (item) => track.transaction(() => editor.addItem(item)),
        removeItems: bindMutation(removeItems),
        createOrUpdateItemValue: bindMutation(createOrUpdateItemValue),
        updateItemsInRange: bindMutation(updateItemsInRange),
        updateItemsInRangeWithEasing: bindMutation(updateItemsInRangeWithEasing),
        pasteItemsAtPosition: bindMutation(pasteItemsAtPosition),
        duplicateItems: bindMutation(duplicateItems),
        removeRedundantItems: bindMutation(removeRedundantItems),
        moveItems: bindMutation(moveItems),
    };
};
//# sourceMappingURL=createControlEditor.js.map