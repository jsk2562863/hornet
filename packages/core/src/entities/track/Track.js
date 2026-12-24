import { combineSubscription, Emitter, ObservableValue, } from "@signal-app/observable";
import { flow } from "lodash";
import { deserializeTickOrderedArray, TickOrderedArray, } from "../../data/OrdererdArray/TickOrderedArray";
import { getColorEvent, getMaxTick, getPan, getProgramChangeEvent, getTempo, getTrackNameEvent, getVolume, } from "../event";
import { isNoteEvent, isTimeSignatureEvent, isTrackNameEvent, } from "../event/identify";
import { isSignalTrackColorEvent, } from "../event/signalEvents";
import * as Mutations from "./mutations";
import * as Queries from "./queries";
export const UNASSIGNED_TRACK_ID = -1;
export class Track {
    _id = new ObservableValue(UNASSIGNED_TRACK_ID);
    _events = new TickOrderedArray();
    _name = new ObservableValue(undefined);
    _color = new ObservableValue(undefined);
    _timeSignatureEvents = new ObservableValue([]);
    _endOfTrack = new ObservableValue(0);
    _channel = new ObservableValue(undefined);
    _onEventsChanged = new Emitter();
    _onIsRhythmTrackChanged = new Emitter();
    _onIsConductorTrackChanged = new Emitter();
    _onChanged;
    _filteredEventsObservers = new Set();
    unsubscribeReaction = null;
    constructor() {
        this._onChanged = {
            subscribe: combineSubscription([
                this._id.onChanged.subscribe,
                this._channel.onChanged.subscribe,
                this._onEventsChanged.subscribe,
            ]),
        };
        this.setupReactions();
    }
    setupReactions() {
        this.unsubscribeReaction?.();
        this.unsubscribeReaction = this._events.onChange.subscribe((change) => {
            const changedEvents = ("added" in change ? change.added : []).concat("removed" in change ? change.removed : []);
            this._onEventsChanged.emit();
            this.didEventsChanged(changedEvents);
            // Reactively maintain endOfTrack
            if ("added" in change) {
                for (const event of change.added) {
                    this.extendEndOfTrack(event);
                }
            }
        });
    }
    didEventsChanged = (changedEvents) => {
        this.emitFilteredEventsChanged(changedEvents);
        if (changedEvents.some(isTrackNameEvent)) {
            const nextName = getTrackNameEvent(this.events)?.text;
            this._name.set(nextName);
        }
        if (changedEvents.some(isSignalTrackColorEvent)) {
            const nextColor = getColorEvent(this.events);
            this._color.set(nextColor);
        }
        if (changedEvents.some(isTimeSignatureEvent)) {
            this._timeSignatureEvents.set(this.events.filter(isTimeSignatureEvent));
        }
    };
    emitFilteredEventsChanged(changedEvents) {
        if (changedEvents.length === 0) {
            return;
        }
        for (const observer of this._filteredEventsObservers) {
            if (observer.emitter.listenerCount > 0 &&
                changedEvents.some((event) => observer.predicate(event))) {
                observer.emitter.emit();
            }
        }
    }
    afterDeserialize() {
        this.didEventsChanged(this.events);
        this.setupReactions();
    }
    get onChanged() {
        return this._onChanged;
    }
    get onIdChanged() {
        return this._id.onChanged;
    }
    get onIsRhythmTrackChanged() {
        return this._onIsRhythmTrackChanged;
    }
    get onIsConductorTrackChanged() {
        return this._onIsConductorTrackChanged;
    }
    get onChannelChanged() {
        return this._channel.onChanged;
    }
    get onEndOfTrackChanged() {
        return this._endOfTrack.onChanged;
    }
    get onTimeSignatureEventsChanged() {
        return this._timeSignatureEvents.onChanged;
    }
    get onNameChanged() {
        return this._name.onChanged;
    }
    get onColorChanged() {
        return this._color.onChanged;
    }
    get onEventsChanged() {
        return this._onEventsChanged;
    }
    subscribeEventsChanged = (predicate, listener) => {
        const emitter = new Emitter();
        const observer = { predicate, emitter };
        this._filteredEventsObservers.add(observer);
        const unsubscribe = emitter.subscribe(listener);
        return () => {
            unsubscribe();
            this._filteredEventsObservers.delete(observer);
        };
    };
    get timeSignatureEvents() {
        return this._timeSignatureEvents.value;
    }
    get events() {
        return this._events.getArray();
    }
    get endOfTrack() {
        return this._endOfTrack.value;
    }
    set endOfTrack(value) {
        this._endOfTrack.set(value);
    }
    get id() {
        return this._id.value;
    }
    set id(value) {
        this._id.set(value);
    }
    get channel() {
        return this._channel.value;
    }
    set channel(value) {
        if (this._channel.value === value) {
            return;
        }
        const wasRhythmTrack = this.isRhythmTrack;
        const wasConductorTrack = this.isConductorTrack;
        this._channel.set(value);
        if (wasRhythmTrack !== this.isRhythmTrack) {
            this._onIsRhythmTrackChanged.emit();
        }
        if (wasConductorTrack !== this.isConductorTrack) {
            this._onIsConductorTrackChanged.emit();
        }
    }
    addEvents = (events) => {
        const result = this.transaction(() => {
            const dontMoveChannelEvent = this.isConductorTrack;
            return events
                .filter((e) => (dontMoveChannelEvent ? e.type !== "channel" : true))
                .map((e) => this.addEvent(e));
        });
        return result;
    };
    transaction = (func) => {
        return this._events.transaction(() => func(this));
    };
    mutate = (fn) => {
        return this._events.transaction(() => fn(this._events));
    };
    query = (fn) => {
        return fn(this._events);
    };
    /* queries */
    bindQuery = (fn) => flow(fn, this.query);
    getEvents = this.bindQuery(Queries.getAll);
    getEventById = this.bindQuery(Queries.getEventById);
    getEventsByIds = this.bindQuery(Queries.getEventsByIds);
    hasProgramChangeEventAfter = this.bindQuery(Queries.hasProgramChangeEventAfter);
    getProgramChangeEvent = (tick) => getProgramChangeEvent(tick)(this.events);
    getVolume = (tick) => getVolume(tick)(this.events);
    getPan = (tick) => getPan(tick)(this.events);
    /* mutations */
    bindMutation = (fn) => flow(fn, this.mutate);
    addEvent = this.bindMutation(Mutations.addEvent);
    updateEvent = this.bindMutation(Mutations.updateEvent);
    updateEvents = this.bindMutation(Mutations.updateEvents);
    removeEvent = this.bindMutation((id) => Mutations.removeEvents([id]));
    removeEvents = this.bindMutation(Mutations.removeEvents);
    createOrUpdate = this.bindMutation(Mutations.createOrUpdate);
    setColor = this.bindMutation(Mutations.setColor);
    setName = this.bindMutation(Mutations.setName);
    setProgramNumberAt = this.bindMutation(Mutations.setProgramNumberAt);
    insertProgramChangeAt = this.bindMutation(Mutations.insertProgramChangeAt);
    setProgramNumberById = this.bindMutation(Mutations.setProgramNumberById);
    setPan = this.bindMutation(Mutations.setPan);
    setVolume = this.bindMutation(Mutations.setVolume);
    batchUpdateNotesVelocity = Mutations.batchUpdateNotesVelocity(this);
    /* conductor track features */
    getTempo = (tick) => getTempo(tick)(this.events);
    setTempo = flow(Mutations.setTempo, this.mutate);
    /* helper */
    updateEndOfTrack = () => {
        this.endOfTrack = getMaxTick(this.events);
    };
    extendEndOfTrack = (newEvent) => {
        if (isNoteEvent(newEvent)) {
            this.endOfTrack = Math.max(this.endOfTrack, newEvent.tick + newEvent.duration);
        }
    };
    get name() {
        return this._name.value;
    }
    get color() {
        return this._color.value;
    }
    get isConductorTrack() {
        return this.channel === undefined;
    }
    get isRhythmTrack() {
        return this.channel === 9;
    }
    clone = () => {
        const track = new Track();
        track.channel = this.channel;
        track.addEvents(this.events.map((e) => ({ ...e })));
        return track;
    };
    serialize = () => {
        return {
            id: this.id,
            _events: this._events.serialize(),
            channel: this.channel,
            endOfTrack: this.endOfTrack,
        };
    };
    static deserialize(json) {
        const serialized = (json ?? {});
        const track = new Track();
        track._events = deserializeTickOrderedArray(serialized._events ?? {});
        track.id = serialized.id ?? UNASSIGNED_TRACK_ID;
        track.channel = serialized.channel;
        track.endOfTrack = serialized.endOfTrack ?? 0;
        track.afterDeserialize();
        return track;
    }
}
//# sourceMappingURL=Track.js.map