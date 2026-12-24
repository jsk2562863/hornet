import type { Song } from "@signal-app/core";
export declare const createArrangeEditor: (song: Song) => {
    observeItems: (listener: () => void) => import("@signal-app/observable").Unsubscribe;
    observeTrackCount: (listener: () => void) => import("@signal-app/observable").Unsubscribe;
    getTrackCount: () => number;
    listNotes: () => readonly import("./entities").ArrangeNote[];
    getEventIdsInSelection: (selection: import("./entities").ArrangeSelection) => {
        [trackIndex: number]: number[];
    };
    hasEventsInSelection: (selection: import("./entities").ArrangeSelection) => boolean;
    getEventsClipboardData: (selection: import("./entities").ArrangeSelection) => {
        type: "arrange_events";
        events: Record<string | number, any[]>;
        selectedTrackIndex: number;
    };
    moveEvents: (eventIdForTrackIndex: {
        [trackIndex: number]: number[];
    }, delta: import("./entities").ArrangePoint) => {
        [trackIndex: number]: number[];
    };
    duplicateSelection: (selection: import("./entities").ArrangeSelection) => import("./entities").ArrangeSelection;
    removeSelection: (selection: import("./entities").ArrangeSelection) => void;
    transposeSelection: (selection: import("./entities").ArrangeSelection, deltaPitch: number) => void;
    batchUpdateSelectionVelocity: (selection: import("./entities").ArrangeSelection, operation: import("@signal-app/core").BatchUpdateOperation) => void;
    pasteEventsAt: (data: {
        type: "arrange_events";
        events: Record<string | number, any[]>;
        selectedTrackIndex: number;
    }, position: number, selectedTrackIndex: number) => void;
};
