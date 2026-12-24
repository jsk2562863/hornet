import { isSetTempoEvent } from "@signal-app/core";
import { addTempoItem, updateTempoItems } from "./trackMutations/tempo";
import { getTempoItemById, getTempoItems } from "./trackQueries/tempo";
export class TrackTempoEditor {
    conductorTrack;
    constructor(conductorTrack) {
        this.conductorTrack = conductorTrack;
    }
    getItems = () => getTempoItems(this.conductorTrack);
    getById = (id) => getTempoItemById(id)(this.conductorTrack);
    addItem = (item) => addTempoItem(item)(this.conductorTrack);
    removeItem = (id) => {
        this.conductorTrack.removeEvent(id);
    };
    updateItem = (item) => updateTempoItems([item])(this.conductorTrack);
    observeItems = (listener) => this.conductorTrack.subscribeEventsChanged(isSetTempoEvent, listener);
}
//# sourceMappingURL=TrackTempoEditor.js.map