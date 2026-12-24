import { type Range } from "@signal-app/core";
import type { ControlItem } from "../entities/ControlItem";
import type { ClipboardData } from "../entities/clipboardTypes";
import type { ControlEditorQuery } from "./type";
export declare const getItemsByIds: (ids: readonly number[]) => ControlEditorQuery<readonly ControlItem[]>;
export declare const getItemsClipboardData: (ids: readonly number[]) => ControlEditorQuery<ClipboardData | null>;
export declare const getItemsInRangeWithPrevious: (tickRange: Range) => ControlEditorQuery<readonly ControlItem[]>;
