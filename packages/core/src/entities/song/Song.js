import { combineSubscription, Emitter, ObservableValue, switchSubscription, } from "@signal-app/observable";
import { Measure } from "../measure/Measure";
import { Track } from "../track";
import { emptyTrack } from "../track/TrackFactory";
import { collectAllEvents } from "./collectAllEvents";
const END_MARGIN = 480 * 30;
const DEFAULT_TIME_BASE = 480;
export class Song {
    _tracks = new ObservableValue([]);
    _conductorTrack = new ObservableValue(undefined);
    _tracksSnapshot = [];
    _filepath = new ObservableValue("");
    _timebase = new ObservableValue(DEFAULT_TIME_BASE);
    _name = new ObservableValue("");
    fileHandle = null;
    _cloudSongId = new ObservableValue(null);
    cloudSongDataId = null;
    _isSaved = new ObservableValue(true);
    lastTrackId = 0;
    _measures = new ObservableValue([]);
    _onEndOfSongChanged = new Emitter();
    allEventsCache = [];
    isAllEventsCacheDirty = true;
    unsubscribeSubscriptions = null;
    constructor() {
        this.setupSubscriptions();
    }
    setupSubscriptions() {
        this.unsubscribeSubscriptions?.();
        const subscriptions = [
            // when name, tracks, or timebase changes, mark the song as unsaved
            combineSubscription([
                this.onNameChanged.subscribe,
                this.onTracksChanged.subscribe,
                this.onTimebaseChanged.subscribe,
                switchSubscription(this.onTracksChanged.subscribe, () => combineSubscription(this.tracks.map((track) => track.onChanged.subscribe))),
            ])(() => {
                this._isSaved.set(false);
            }),
            // when tracks change, update the snapshot
            this.onTracksChanged.subscribe(() => {
                this._tracksSnapshot = [...this.tracks];
                this.refreshConductorTrack();
            }),
            // when timebase or conductor track changes, update measures
            combineSubscription([
                this.onTimebaseChanged.subscribe,
                this.onConductorTrackChanged.subscribe,
                switchSubscription(this.onConductorTrackChanged.subscribe, () => this.conductorTrack?.onTimeSignatureEventsChanged.subscribe),
            ])(() => {
                this.updateMeasures();
            }),
            // when each track's endOfTrack changes, update endOfSong
            switchSubscription(this.onTracksChanged.subscribe, () => combineSubscription(this.tracks.map((track) => track.onEndOfTrackChanged.subscribe)))(() => {
                this._onEndOfSongChanged.emit();
            }),
            // when each track's isConductorTrack changes, refresh conductor track
            switchSubscription(this.onTracksChanged.subscribe, () => combineSubscription(this.tracks.map((track) => track.onIsConductorTrackChanged.subscribe)))(() => {
                this.refreshConductorTrack();
            }),
            switchSubscription(this.onTracksChanged.subscribe, () => combineSubscription(this.tracks.map((track) => track.onChanged.subscribe)))(() => {
                this.isAllEventsCacheDirty = true;
            }),
        ];
        this.unsubscribeSubscriptions = () => {
            subscriptions.forEach((unsubscribe) => unsubscribe());
        };
        this._tracksSnapshot = [...this.tracks];
        this.refreshConductorTrack();
    }
    updateMeasures() {
        const timeSignatures = this.conductorTrack?.timeSignatureEvents ?? [];
        this._measures.set(Measure.fromTimeSignatures(timeSignatures, this.timebase));
    }
    refreshConductorTrack() {
        this._conductorTrack.set(this.tracks.find((t) => t.isConductorTrack));
    }
    afterDeserialize() {
        this._tracksSnapshot = [...this.tracks];
        this.setupSubscriptions();
    }
    generateTrackId() {
        return this.lastTrackId++;
    }
    insertTrack(t, index) {
        // 最初のトラックは Conductor Track なので channel を設定しない
        if (t.channel === undefined && this.tracks.length > 0) {
            t.channel = t.channel || this.tracks.length - 1;
        }
        t.id = this.generateTrackId();
        const tracks = [...this.tracks];
        tracks.splice(index, 0, t);
        this.tracks = tracks;
    }
    addTrack(t) {
        this.insertTrack(t, this.tracks.length);
    }
    removeTrack(id) {
        this.tracks = this.tracks.filter((t) => t.id !== id);
    }
    // Moves the track to the position of `overId`.
    moveTrack(id, overId) {
        const from = this.tracks.findIndex((t) => t.id === id);
        const to = this.tracks.findIndex((t) => t.id === overId);
        if (from === -1 || to === -1) {
            return;
        }
        const tracks = [...this.tracks];
        const [track] = tracks.splice(from, 1);
        tracks.splice(to, 0, track);
        this.tracks = tracks;
    }
    addNewTrack() {
        this.addTrack(emptyTrack(this.nextChannel()));
    }
    insertNewTrack(index) {
        this.insertTrack(emptyTrack(this.nextChannel()), index);
    }
    // Inserts a copy of the track right after it.
    duplicateTrack(id) {
        const index = this.tracks.findIndex((t) => t.id === id);
        if (index === -1) {
            return;
        }
        const newTrack = this.tracks[index].clone();
        newTrack.channel = undefined;
        this.insertTrack(newTrack, index + 1);
    }
    nextChannel() {
        return Math.min(this.tracks.length - 1, 0xf);
    }
    get tracks() {
        return this._tracks.value;
    }
    set tracks(value) {
        this._tracks.set(value);
    }
    get onTracksChanged() {
        return this._tracks.onChanged;
    }
    get conductorTrack() {
        return this._conductorTrack.value;
    }
    get onConductorTrackChanged() {
        return this._conductorTrack.onChanged;
    }
    get name() {
        return this._name.value;
    }
    set name(value) {
        this._name.set(value);
    }
    get onNameChanged() {
        return this._name.onChanged;
    }
    get timebase() {
        return this._timebase.value;
    }
    set timebase(value) {
        this._timebase.set(value);
    }
    get onTimebaseChanged() {
        return this._timebase.onChanged;
    }
    get filepath() {
        return this._filepath.value;
    }
    set filepath(value) {
        this._filepath.set(value);
    }
    get onFilepathChanged() {
        return this._filepath.onChanged;
    }
    get isSaved() {
        return this._isSaved.value;
    }
    set isSaved(value) {
        this._isSaved.set(value);
    }
    get onIsSavedChanged() {
        return this._isSaved.onChanged;
    }
    get cloudSongId() {
        return this._cloudSongId.value;
    }
    set cloudSongId(value) {
        this._cloudSongId.set(value);
    }
    get onCloudSongIdChanged() {
        return this._cloudSongId.onChanged;
    }
    get onMeasuresChanged() {
        return this._measures.onChanged;
    }
    getTrack(id) {
        return this.tracks.find((t) => t.id === id);
    }
    getTracksSnapshot = () => {
        return this._tracksSnapshot;
    };
    get measures() {
        return this._measures.value;
    }
    get endOfSong() {
        const eos = Math.max(...this.tracks.map((t) => t.endOfTrack));
        return (eos ?? 0) + END_MARGIN;
    }
    get onEndOfSongChanged() {
        return this._onEndOfSongChanged;
    }
    updateEndOfSong() {
        this.tracks.forEach((t) => t.updateEndOfTrack());
    }
    get allEvents() {
        if (!this.isAllEventsCacheDirty) {
            return this.allEventsCache;
        }
        this.allEventsCache = collectAllEvents(this.tracks);
        this.isAllEventsCacheDirty = false;
        return this.allEventsCache;
    }
    serialize() {
        return {
            tracks: this.tracks.map((track) => track.serialize()),
            name: this.name,
            filepath: this.filepath,
            timebase: this.timebase,
            lastTrackId: this.lastTrackId,
            isSaved: this.isSaved,
        };
    }
    static deserialize(json) {
        const serialized = (json ?? {});
        const song = new Song();
        song.tracks = (serialized.tracks ?? []).map((track) => Track.deserialize(track));
        song.name = serialized.name ?? "";
        song.filepath = serialized.filepath ?? "";
        song.timebase = serialized.timebase ?? DEFAULT_TIME_BASE;
        song.lastTrackId = serialized.lastTrackId ?? 0;
        song.isSaved = serialized.isSaved ?? true;
        song.afterDeserialize();
        return song;
    }
}
//# sourceMappingURL=Song.js.map