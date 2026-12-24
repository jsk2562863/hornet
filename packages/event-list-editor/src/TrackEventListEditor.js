import { ObservableValue } from "@signal-app/observable";
import { getEventController } from "./entities/EventController";
import { getEventsByIdsOrAll } from "./trackQueries/queries";
// Unlike the other domain editors (tempo/control/pianoroll/arrange), this
// editor's items are heterogeneous by design - it's a generic inspector over
// whatever TrackEvent subtype is currently in view - so there's no single
// simplified DTO to compose mutations from. A plain class is enough: each
// method is a thin, single-call delegation to an existing core Track mutator
// or query, not a point-free combinator built from smaller primitives.
export class TrackEventListEditor {
    track;
    _items = new ObservableValue([]);
    _selectedIds = [];
    // Recreated only in updateSelectedIds, not per checked event.
    _matchesSelection = () => true;
    unsubscribeEventsChanged;
    constructor(track) {
        this.track = track;
        this.updateItems();
        this.unsubscribeEventsChanged = this.track.subscribeEventsChanged((e) => this._matchesSelection(e), this.updateItems);
    }
    dispose = () => {
        this.unsubscribeEventsChanged();
    };
    // ids: which events to show. Empty means show every event in the track.
    updateSelectedIds = (ids) => {
        this._selectedIds = ids;
        const idSet = new Set(ids);
        this._matchesSelection =
            ids.length > 0 ? (e) => idSet.has(e.id) : () => true;
        this.updateItems();
    };
    updateItems = () => {
        const events = getEventsByIdsOrAll(this._selectedIds)(this.track);
        this._items.set(events.map((e) => ({
            id: e.id,
            tick: e.tick,
            controller: getEventController(e),
        })));
    };
    get items() {
        return this._items.value;
    }
    get onItemsChanged() {
        return this._items.onChanged;
    }
    removeEvent = (id) => {
        this.track.removeEvents([id]);
    };
    updateEvent = (id, patch) => {
        this.track.updateEvent(id, patch);
    };
}
//# sourceMappingURL=TrackEventListEditor.js.map