export const isNoteEvent = (e) => "subtype" in e && e.subtype === "note";
export const isTrackNameEvent = (e) => "subtype" in e && e.subtype === "trackName";
export const isProgramChangeEvent = (e) => "subtype" in e && e.subtype === "programChange";
export const isPitchBendEvent = (e) => "subtype" in e && e.subtype === "pitchBend";
export const isEndOfTrackEvent = (e) => "subtype" in e && e.subtype === "endOfTrack";
export const isSetTempoEvent = (e) => "subtype" in e && e.subtype === "setTempo";
export const isTimeSignatureEvent = (e) => "subtype" in e && e.subtype === "timeSignature";
export const isControllerEvent = (e) => "subtype" in e && e.subtype === "controller";
export const isControllerEventWithType = (controllerType) => (e) => isControllerEvent(e) && e.controllerType === controllerType;
export const isVolumeEvent = isControllerEventWithType(7);
export const isPanEvent = isControllerEventWithType(10);
export const isModulationEvent = isControllerEventWithType(1);
export const isExpressionEvent = isControllerEventWithType(0x0b);
export const isSequencerSpecificEvent = (e) => "subtype" in e && e.subtype === "sequencerSpecific";
export const isRedundantEvents = (event) => (e) => e.type === event.type &&
    e.tick === event.tick &&
    ("subtype" in e && "subtype" in event
        ? e.subtype === event.subtype
        : true) &&
    ("controllerType" in e && "controllerType" in event
        ? e.controllerType === event.controllerType
        : true);
//# sourceMappingURL=identify.js.map