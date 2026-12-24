import { isSequencerSpecificEvent, } from "../entities";
import { mapToSignalEvent } from "../entities/event/signalEvents";
import { assemble as assembleNotes } from "./noteAssembler";
export function addTick(events) {
    let tick = 0;
    return events.map((e) => {
        const { deltaTime, ...rest } = e;
        tick += deltaTime;
        return {
            ...rest,
            tick,
        };
    });
}
const removeUnnecessaryProps = (e) => {
    // biome-ignore lint/suspicious/noExplicitAny: we should correctly type this function in the future
    const { channel, ...ev } = e;
    return ev;
};
export const isSupportedEvent = (e) => !(e.type === "meta" && e.subtype === "endOfTrack");
const toSignalEvent = (e) => {
    if (isSequencerSpecificEvent(e)) {
        return mapToSignalEvent(e);
    }
    return e;
};
export function toTrackEvents(events) {
    const tickedEvents = addTick(events.filter(isSupportedEvent));
    const trackEvents = assembleNotes(tickedEvents).map(removeUnnecessaryProps);
    return trackEvents.map(toSignalEvent);
}
// toTrackEvents without addTick
export function tickedEventsToTrackEvents(events) {
    const trackEvents = assembleNotes(events.filter(isSupportedEvent)).map(removeUnnecessaryProps);
    return trackEvents.map(toSignalEvent);
}
//# sourceMappingURL=toTrackEvents.js.map