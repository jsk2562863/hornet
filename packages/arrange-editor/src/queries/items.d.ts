import { type TrackEvent } from "@signal-app/core";
import type { ArrangeNote } from "../entities/ArrangeNote";
import type { ArrangeSelection } from "../entities/ArrangeSelection";
import type { ArrangeEventsClipboardData } from "../entities/clipboardTypes";
import type { ArrangeEditorQuery } from "./type";
export declare const listNotes: ArrangeEditorQuery<readonly ArrangeNote[]>;
export declare const getEventIdsInSelection: (selection: ArrangeSelection) => ArrangeEditorQuery<{
    [trackIndex: number]: number[];
}>;
export declare const getEventsInSelection: (selection: ArrangeSelection) => ArrangeEditorQuery<{
    [trackIndex: number]: TrackEvent[];
}>;
export declare const hasEventsInSelection: (selection: ArrangeSelection) => ArrangeEditorQuery<boolean>;
export declare const getEventsClipboardData: (selection: ArrangeSelection) => ArrangeEditorQuery<ArrangeEventsClipboardData>;
