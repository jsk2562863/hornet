import { type BatchUpdateOperation } from "@signal-app/core";
import type { ArrangePoint } from "../entities/ArrangePoint";
import type { ArrangeSelection } from "../entities/ArrangeSelection";
import type { ArrangeEventsClipboardData } from "../entities/clipboardTypes";
import type { ArrangeEditorMutator } from "./type";
export declare const moveEvents: (eventIdForTrackIndex: {
    [trackIndex: number]: number[];
}, delta: ArrangePoint) => ArrangeEditorMutator<{
    [trackIndex: number]: number[];
}>;
export declare const duplicateSelection: (selection: ArrangeSelection) => ArrangeEditorMutator<ArrangeSelection>;
export declare const removeSelection: (selection: ArrangeSelection) => ArrangeEditorMutator<void>;
export declare const transposeSelection: (selection: ArrangeSelection, deltaPitch: number) => ArrangeEditorMutator<void>;
export declare const batchUpdateSelectionVelocity: (selection: ArrangeSelection, operation: BatchUpdateOperation) => ArrangeEditorMutator<void>;
export declare const pasteEventsAt: (data: ArrangeEventsClipboardData, position: number, selectedTrackIndex: number) => ArrangeEditorMutator<void>;
