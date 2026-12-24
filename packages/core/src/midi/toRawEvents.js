import flatten from "lodash/flatten";
import { isSignalEvent, mapFromSignalEvent, } from "../entities";
import { deassemble as deassembleNote } from "./noteAssembler";
// events in each tracks
export function addDeltaTime(events) {
    let prevTick = 0;
    return events
        .sort((a, b) => a.tick - b.tick)
        .map((e) => {
        const newEvent = {
            ...e,
            deltaTime: Math.round(e.tick) - Math.round(prevTick),
        };
        // biome-ignore lint/suspicious/noExplicitAny: ignore
        delete newEvent.tick;
        prevTick = e.tick;
        return newEvent;
    });
}
// convert the signal event to the normal sequencer specific event
const fromSignalEvent = (e) => {
    if (isSignalEvent(e)) {
        return mapFromSignalEvent(e);
    }
    return e;
};
export function toRawEvents(events) {
    const a = flatten(events.map(fromSignalEvent).map(deassembleNote));
    const c = addDeltaTime(a);
    return c;
}
//# sourceMappingURL=toRawEvents.js.map