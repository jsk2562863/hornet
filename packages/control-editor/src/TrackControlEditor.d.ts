import type { Track } from "@signal-app/core";
import type { Unsubscribe } from "@signal-app/observable";
import type { ControlItem } from "./entities/ControlItem";
import { ValueEventType } from "./entities/ValueEventType";
export declare class TrackControlEditor {
    private readonly track;
    readonly type: ValueEventType;
    private readonly predicate;
    private readonly factory;
    constructor(track: Track, type: ValueEventType);
    getItems: () => readonly ControlItem[];
    getById: (id: number) => ControlItem | undefined;
    addItem: (item: Omit<ControlItem, "id">) => ControlItem;
    removeItem: (id: number) => void;
    updateItem: (item: ControlItem) => void;
    observeItems: (listener: () => void) => Unsubscribe;
    createPreviewEvent: (value: number) => import("midifile-ts").PitchBendEvent | import("midifile-ts").ControllerEvent;
}
