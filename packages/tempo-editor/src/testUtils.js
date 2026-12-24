import { bpmToUSecPerBeat, setTempoMidiEvent, Track } from "@signal-app/core";
import { TrackTempoEditor } from "./TrackTempoEditor";
export const createTrackTempoEditor = (items = []) => {
    const conductorTrack = new Track();
    conductorTrack.addEvents(items.map((item) => ({
        ...setTempoMidiEvent(0, Math.floor(bpmToUSecPerBeat(item.bpm))),
        tick: item.tick,
    })));
    return new TrackTempoEditor(conductorTrack);
};
//# sourceMappingURL=testUtils.js.map