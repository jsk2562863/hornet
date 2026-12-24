import { bpmToUSecPerBeat, uSecPerBeatToBPM, } from "@signal-app/core";
import { clamp } from "lodash";
export const setTempoEventToTempoItem = (event) => ({
    id: event.id,
    tick: event.tick,
    bpm: uSecPerBeatToBPM(event.microsecondsPerBeat),
});
export const tempoItemToSetTempoEvent = (item) => ({
    id: item.id,
    type: "meta",
    subtype: "setTempo",
    tick: item.tick,
    microsecondsPerBeat: Math.floor(bpmToUSecPerBeat(item.bpm)),
});
export const moveTempoItem = (deltaTick, deltaValue, maxBPM) => (item) => ({
    ...item,
    tick: Math.max(0, Math.floor(item.tick + deltaTick)),
    bpm: clamp(item.bpm + deltaValue, 0, maxBPM),
});
//# sourceMappingURL=transform.js.map