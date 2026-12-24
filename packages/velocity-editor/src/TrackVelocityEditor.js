import { isEventOverlapRange, isNoteEvent, } from "@signal-app/core";
import { updateVelocitiesInRange } from "./trackMutations/note";
// Velocity is one of control-pane's lanes (alongside the pitchBend/controller
// lanes served by @signal-app/control-editor), but it edits NoteEvent.velocity
// rather than a ValueEventType-shaped value event, so it has its own facade.
// It does the simplest correct thing (read the track's full event list per
// query) rather than point-free primitives/composed mutators, since there's no
// batch business logic to compose here beyond single delegations to core Track
// mutators.
export class TrackVelocityEditor {
    track;
    constructor(track) {
        this.track = track;
    }
    getNotesInRange = (range) => this.track.events
        .filter(isEventOverlapRange(range))
        .filter(isNoteEvent)
        .map((e) => ({ id: e.id, tick: e.tick, velocity: e.velocity }));
    observeItems = (listener) => this.track.subscribeEventsChanged(isNoteEvent, listener);
    setVelocity = (noteIds, velocity) => {
        this.track.updateEvents(noteIds.map((id) => ({ id, velocity })));
    };
    updateVelocityInRange = (noteIds, startTick, startValue, endTick, endValue) => {
        updateVelocitiesInRange(noteIds, startTick, startValue, endTick, endValue)(this.track);
    };
}
//# sourceMappingURL=TrackVelocityEditor.js.map