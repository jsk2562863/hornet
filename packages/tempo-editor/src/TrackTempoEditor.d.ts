import { type Track } from "@signal-app/core";
import type { Unsubscribe } from "@signal-app/observable";
import type { TempoItem } from "./entities";
export declare class TrackTempoEditor {
    private readonly conductorTrack;
    constructor(conductorTrack: Track);
    getItems: () => readonly TempoItem[];
    getById: (id: number) => TempoItem | undefined;
    addItem: (item: Omit<TempoItem, "id">) => TempoItem;
    removeItem: (id: number) => void;
    updateItem: (item: TempoItem) => void;
    observeItems: (listener: () => void) => Unsubscribe;
}
