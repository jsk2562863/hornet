import { batchUpdateSelectionVelocity, duplicateSelection, moveEvents, pasteEventsAt, removeSelection, transposeSelection, } from "./mutations";
import { getEventIdsInSelection, getEventsClipboardData, hasEventsInSelection, } from "./queries";
import { SongArrangeEditor } from "./SongArrangeEditor";
export const createArrangeEditor = (song) => {
    const editor = new SongArrangeEditor(song);
    const bindQuery = (fn) => (...args) => fn(...args)(editor);
    // Each mutation runs inside a transaction spanning every track, so a
    // composed mutation that touches many events emits one change
    // notification instead of one per event.
    const bindMutation = (fn) => (...args) => editor.transaction(() => fn(...args)(editor));
    return {
        observeItems: editor.observeItems,
        observeTrackCount: editor.observeTrackCount,
        // queries
        getTrackCount: () => editor.trackCount,
        listNotes: editor.getArrangeNotes,
        getEventIdsInSelection: bindQuery(getEventIdsInSelection),
        hasEventsInSelection: bindQuery(hasEventsInSelection),
        getEventsClipboardData: bindQuery(getEventsClipboardData),
        // mutations
        moveEvents: bindMutation(moveEvents),
        duplicateSelection: bindMutation(duplicateSelection),
        removeSelection: bindMutation(removeSelection),
        transposeSelection: bindMutation(transposeSelection),
        batchUpdateSelectionVelocity: bindMutation(batchUpdateSelectionVelocity),
        pasteEventsAt: bindMutation(pasteEventsAt),
    };
};
//# sourceMappingURL=createArrangeEditor.js.map