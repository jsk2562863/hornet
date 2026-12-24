import { flow, max, maxBy, min } from "lodash";
import uniq from "lodash/uniq";
import { filter, isNotUndefined } from "../../helpers/array";
import { isControllerEvent, isControllerEventWithType, isEndOfTrackEvent, isNoteEvent, isPanEvent, isPitchBendEvent, isProgramChangeEvent, isRedundantEvents, isSetTempoEvent, isTimeSignatureEvent, isTrackNameEvent, isVolumeEvent, } from "./identify";
import { isSignalTrackColorEvent, } from "./signalEvents";
export const getLast = (events) => maxBy(events, (e) => e.tick);
export const isTickBefore = (tick) => (e) => e.tick <= tick;
export const getVolume = (tick) => flow(filter(isVolumeEvent), filter(isTickBefore(tick)), getLast);
export const getPan = (tick) => flow(filter(isPanEvent), filter(isTickBefore(tick)), getLast);
export const getTrackNameEvent = flow(filter(isTrackNameEvent), getLast);
export const getTempoEvent = (tick) => flow(filter(isSetTempoEvent), filter(isTickBefore(tick)), getLast);
export const getTimeSignatureEvent = (tick) => flow(filter(isTimeSignatureEvent), filter(isTickBefore(tick)), getLast);
export const getProgramChangeEvent = (tick) => flow(filter(isProgramChangeEvent), filter(isTickBefore(tick)), getLast);
export const getControllerEventWithType = (controllerType, tick) => flow(filter(isControllerEventWithType(controllerType)), filter(isTickBefore(tick)), getLast);
export const getEndOfTrackEvent = flow(filter(isEndOfTrackEvent), getLast);
export const getTempo = (tick) => (events) => {
    const e = getTempoEvent(tick)(events);
    if (e === undefined) {
        return undefined;
    }
    return 60000000 / e.microsecondsPerBeat;
};
export const getColorEvent = (events) => {
    return events.filter(isSignalTrackColorEvent)[0];
};
// collect events which will be retained in the synthesizer
export const getStatusEvents = (tick) => (events) => {
    const controlEvents = events
        .filter(isControllerEvent)
        .filter(isTickBefore(tick));
    // remove duplicated control types
    const recentControlEvents = uniq(controlEvents.map((e) => e.controllerType))
        .map((type) => getLast(controlEvents.filter(isControllerEventWithType(type))))
        .filter(isNotUndefined);
    const setTempo = getLast(events.filter(isSetTempoEvent).filter(isTickBefore(tick)));
    const programChange = getLast(events.filter(isProgramChangeEvent).filter(isTickBefore(tick)));
    const pitchBend = getLast(events.filter(isPitchBendEvent).filter(isTickBefore(tick)));
    return [...recentControlEvents, setTempo, programChange, pitchBend].filter(isNotUndefined);
};
export const getMaxTick = (events) => {
    let maxTick = 0;
    // Use for loop instead of map/filter to avoid the error `Maximum call stack size exceeded`
    for (const e of events) {
        const tick = isNoteEvent(e) ? e.tick + e.duration : e.tick;
        maxTick = Math.max(maxTick, tick);
    }
    return maxTick;
};
export const getRedundantEvents = (event) => (events) => events.filter(isRedundantEvents(event));
export const getTickSpan = (events) => {
    const minTick = min(events.map((e) => e.tick)) ?? 0;
    const maxTick = max(events.map((e) => e.tick)) ?? 0;
    return maxTick - minTick;
};
//# sourceMappingURL=selectors.js.map