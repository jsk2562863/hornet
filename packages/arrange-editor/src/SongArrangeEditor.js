import { combineSubscription, switchSubscription, } from "@signal-app/observable";
import { getArrangeNotesInTrack, } from "./entities/ArrangeNote";
const runTracksTransaction = (tracks, fn) => {
    const runFrom = (index) => index >= tracks.length
        ? fn()
        : tracks[index].transaction(() => runFrom(index + 1));
    return runFrom(0);
};
export class SongArrangeEditor {
    song;
    constructor(song) {
        this.song = song;
    }
    get tracks() {
        return this.song.tracks;
    }
    // A mutation spans several tracks, so every track has to be inside a
    // transaction for the whole operation to emit one change notification.
    transaction = (fn) => runTracksTransaction(this.tracks, fn);
    // queries
    get trackCount() {
        return this.tracks.length;
    }
    getEvents = (trackIndex) => this.tracks[trackIndex]?.events ?? [];
    getEventById = (trackIndex, id) => this.tracks[trackIndex]?.getEventById(id);
    getArrangeNotes = () => this.tracks.flatMap((track, index) => getArrangeNotesInTrack(track.id, index)(track));
    // mutations
    addEvent = (trackIndex, event) => {
        // an event carried over from another track (or the clipboard) still has
        // its old id; Track assigns a fresh one on add.
        const { id: _, ...rest } = event;
        return this.tracks[trackIndex]?.addEvents([rest])[0];
    };
    removeEvent = (trackIndex, id) => {
        this.tracks[trackIndex]?.removeEvent(id);
    };
    updateEvent = (trackIndex, id, update) => {
        this.tracks[trackIndex]?.updateEvent(id, update);
    };
    // Track-list changes only. observeItems also fires on every event change,
    // which would re-render track-count consumers on each note edit.
    observeTrackCount = (listener) => this.song.onTracksChanged.subscribe(listener);
    observeItems = (listener) => combineSubscription([
        this.song.onTracksChanged.subscribe,
        switchSubscription(this.song.onTracksChanged.subscribe, () => combineSubscription(this.song.tracks.map((track) => track.onEventsChanged.subscribe))),
    ])(listener);
}
//# sourceMappingURL=SongArrangeEditor.js.map