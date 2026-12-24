import { flow } from "lodash";
import { bpmToUSecPerBeat } from "../../../helpers/bpm";
import { setTempoMidiEvent, trackNameMidiEvent } from "../../../midi/MidiEvent";
import { getColorEvent, getTempoEvent, getTrackNameEvent, } from "../../event/selectors";
import { createSignalTrackColorEvent, } from "../../event/signalEvents";
import { getAll } from "../queries";
import { updateOrAdd } from "./composed";
import { removeEvent } from "./primitives";
export const setTempo = (bpm, tick) => {
    const microsecondsPerBeat = Math.floor(bpmToUSecPerBeat(bpm));
    return updateOrAdd(getTempoEvent(tick), {
        ...setTempoMidiEvent(0, microsecondsPerBeat),
        tick: 0,
    });
};
export const setName = (text) => updateOrAdd(getTrackNameEvent, {
    ...trackNameMidiEvent(0, text),
    tick: 0,
});
export const setColor = (color) => (events) => {
    if (color === null) {
        const e = flow(getAll(), getColorEvent)(events);
        if (e !== undefined) {
            removeEvent(e.id)(events);
        }
        return;
    }
    updateOrAdd(getColorEvent, createSignalTrackColorEvent(0, 0, color))(events);
};
//# sourceMappingURL=setter.js.map