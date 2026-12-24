import { isEqual } from "lodash";
/**
 * Stores track color information, etc.
 * as sequencer-specific events referring to PreSonus StudioOne.
 *
 * The data part starts with the first 4 characters of Signal as a prefix.
 * The next 1 byte is the event type that defined as SignalEventType, and the rest is the data body of any size.
 */
// 'S' 'i' 'g' 'n'
const signalEventPrefix = "Sign".split("").map((c) => c.charCodeAt(0));
var SignalEventType;
(function (SignalEventType) {
    SignalEventType[SignalEventType["preserved"] = 0] = "preserved";
    SignalEventType[SignalEventType["trackColor"] = 1] = "trackColor";
})(SignalEventType || (SignalEventType = {}));
export const isSignalEvent = (e) => "subtype" in e && e.subtype === "signal";
const identifySignalEvent = (signalEventType) => (e) => isSignalEvent(e) && e.signalEventType === signalEventType;
export const createSignalEvent = (id, tick, signalEventType, data) => ({
    ...data,
    id,
    tick,
    type: "channel",
    subtype: "signal",
    signalEventType,
});
const signalEventToSequencerSpecificEvent = (toData) => (e) => {
    return {
        id: e.id,
        tick: e.tick,
        type: "meta",
        subtype: "sequencerSpecific",
        data: [
            ...signalEventPrefix,
            SignalEventType[e.signalEventType],
            ...toData(e),
        ],
    };
};
const sequencerSpecificEventToSignalEvent = (size, fromData) => (e) => {
    if (e.data.length - 5 !== size) {
        return undefined;
    }
    return createSignalEvent(e.id, e.tick, SignalEventType[e.data[4]], fromData(e.data.slice(5)));
};
const createConverter = (signalEventType, dataSize, fromData, toData) => ({
    create: (id, tick, data) => createSignalEvent(id, tick, signalEventType, data),
    identify: identifySignalEvent(signalEventType),
    fromSequencerSpecificEvent: sequencerSpecificEventToSignalEvent(dataSize, fromData),
    toSequencerSpecificEvent: signalEventToSequencerSpecificEvent(toData),
});
// MARK: - Converters
// 'S' 'i' 'g' 'n' 0x01 A B G R
const trackColorEventConverter = createConverter("trackColor", 4, (data) => ({
    alpha: data[0],
    blue: data[1],
    green: data[2],
    red: data[3],
}), (e) => [e.alpha, e.blue, e.green, e.red]);
export const isSignalTrackColorEvent = trackColorEventConverter.identify;
export const createSignalTrackColorEvent = trackColorEventConverter.create;
// MARK: - Mapping
export const mapToSignalEvent = (e) => {
    if (e.data.length <= 5 || !isEqual(e.data.slice(0, 4), signalEventPrefix)) {
        return e;
    }
    switch (e.data[4]) {
        case SignalEventType.trackColor:
            return trackColorEventConverter.fromSequencerSpecificEvent(e) ?? e;
        default:
            return e;
    }
};
export const mapFromSignalEvent = (e) => {
    switch (e.signalEventType) {
        case "trackColor":
            return trackColorEventConverter.toSequencerSpecificEvent(e);
    }
};
//# sourceMappingURL=signalEvents.js.map