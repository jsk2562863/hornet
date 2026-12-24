import { controlEventToItem } from "./entities/transform";
import { ValueEventType } from "./entities/ValueEventType";
export class TrackControlEditor {
    track;
    type;
    predicate;
    factory;
    constructor(track, type) {
        this.track = track;
        this.type = type;
        const predicate = ValueEventType.getEventPredicate(type);
        this.predicate = (e) => predicate(e);
        this.factory = ValueEventType.getEventFactory(type);
    }
    getItems = () => this.track.getEvents().filter(this.predicate).map(controlEventToItem);
    getById = (id) => {
        const event = this.track.getEventById(id);
        return event !== undefined && this.predicate(event)
            ? controlEventToItem(event)
            : undefined;
    };
    addItem = (item) => {
        const event = this.track.createOrUpdate({
            ...this.factory(item.value),
            tick: item.tick,
        });
        return controlEventToItem(event);
    };
    removeItem = (id) => {
        this.track.removeEvent(id);
    };
    updateItem = (item) => {
        this.track.updateEvent(item.id, item);
    };
    observeItems = (listener) => this.track.subscribeEventsChanged(this.predicate, listener);
    createPreviewEvent = (value) => this.factory(value);
}
//# sourceMappingURL=TrackControlEditor.js.map