import { Range } from "@signal-app/core";
import type { TempoItem } from "../entities";
import type { ClipboardData } from "../entities/clipboardTypes";
import type { TempoEditorQuery } from "./type";
export declare const getItemsByIds: (ids: readonly number[]) => TempoEditorQuery<readonly TempoItem[]>;
export declare const getEventIdsInRange: (range: Range) => TempoEditorQuery<readonly number[]>;
export declare const getItemsClipboardData: (ids: readonly number[]) => TempoEditorQuery<ClipboardData | null>;
