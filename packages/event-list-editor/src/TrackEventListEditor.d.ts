import type { Track } from "@signal-app/core";
import type { EventListItem } from "./entities/EventListItem";
export declare class TrackEventListEditor {
    private readonly track;
    private readonly _items;
    private _selectedIds;
    private _matchesSelection;
    private readonly unsubscribeEventsChanged;
    constructor(track: Track);
    dispose: () => void;
    updateSelectedIds: (ids: readonly number[]) => void;
    private updateItems;
    get items(): readonly EventListItem[];
    get onItemsChanged(): import("@signal-app/observable").Observable<void>;
    removeEvent: (id: number) => void;
    updateEvent: (id: number, patch: Record<string, unknown>) => void;
}
