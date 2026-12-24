import type { Track } from "@signal-app/core";
import type { ControlItem } from "./entities/ControlItem";
import type { ValueEventType } from "./entities/ValueEventType";
export declare const createControlEditor: (track: Track, type: ValueEventType) => {
    type: ValueEventType;
    observeItems: (listener: () => void) => import("@signal-app/observable").Unsubscribe;
    createPreviewEvent: (value: number) => import("midifile-ts").PitchBendEvent | import("midifile-ts").ControllerEvent;
    getItemsByIds: (ids: readonly number[]) => readonly ControlItem[];
    getItemsClipboardData: (ids: readonly number[]) => {
        type: "control_events";
        valueEventType: {
            type: "pitchBend";
        } | {
            type: "controller";
            controllerType: number;
        };
        events: {
            id: number;
            tick: number;
            value: number;
        }[];
    } | null;
    getItemsInRangeWithPrevious: (tickRange: import("@signal-app/core").Range) => readonly ControlItem[];
    addItem: (item: Omit<ControlItem, "id">) => ControlItem;
    removeItems: (ids: readonly number[]) => void;
    createOrUpdateItemValue: (selectedItemIds: readonly number[], value: number, tick: number) => void;
    updateItemsInRange: (from: import("@signal-app/core").InterpolationPoint, to: import("@signal-app/core").InterpolationPoint, quantizeFloor: (tick: number) => number, quantizeUnit: number) => void;
    updateItemsInRangeWithEasing: (from: import("@signal-app/core").InterpolationPoint, to: import("@signal-app/core").InterpolationPoint, quantizeFloor: (tick: number) => number, quantizeUnit: number, easing: (t: number) => number) => void;
    pasteItemsAtPosition: (data: {
        type: "control_events";
        valueEventType: {
            type: "pitchBend";
        } | {
            type: "controller";
            controllerType: number;
        };
        events: {
            id: number;
            tick: number;
            value: number;
        }[];
    }, position: number) => void;
    duplicateItems: (ids: readonly number[]) => readonly number[];
    removeRedundantItems: (ids: readonly number[]) => void;
    moveItems: (ids: readonly number[], deltaTick: number, deltaValue: number, maxValue: number) => void;
};
