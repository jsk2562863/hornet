import { isTimeSignatureEvent, Measure, timeSignatureMidiEvent, } from "@signal-app/core";
// Time signatures live on the conductor track, but where a measure starts
// depends on song-wide values (timebase and every time signature before it),
// so the editor wraps the song rather than a single track.
export class SongRulerEditor {
    song;
    conductorTrack;
    constructor(song, conductorTrack) {
        this.song = song;
        this.conductorTrack = conductorTrack;
    }
    getTimeSignatures = () => this.conductorTrack.timeSignatureEvents;
    getMeasureStartTick = (tick) => Measure.getMeasureStart(this.song.measures, tick, this.song.timebase).tick;
    hasTimeSignatureAt = (tick) => this.getTimeSignatures().some((e) => e.tick === tick);
    // Snaps to the start of the measure containing `tick`. Returns null when a
    // time signature already exists there.
    addTimeSignature = (tick, numerator, denominator) => {
        const track = this.conductorTrack;
        const measureStartTick = this.getMeasureStartTick(tick);
        if (track === undefined || this.hasTimeSignatureAt(measureStartTick)) {
            return null;
        }
        const event = track.addEvent({
            ...timeSignatureMidiEvent(0, numerator, denominator),
            tick: measureStartTick,
        });
        return event;
    };
    updateTimeSignature = (id, numerator, denominator) => {
        const track = this.conductorTrack;
        const event = track?.getEventById(id);
        if (track === undefined || event === undefined) {
            return;
        }
        if (!isTimeSignatureEvent(event)) {
            return;
        }
        track.updateEvent(id, { numerator, denominator });
    };
    removeTimeSignatures = (ids) => {
        this.conductorTrack.removeEvents(ids);
    };
    observeTimeSignatures = (listener) => this.conductorTrack.onTimeSignatureEventsChanged.subscribe(listener);
}
//# sourceMappingURL=SongRulerEditor.js.map