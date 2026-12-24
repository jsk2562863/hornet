import { controllerMidiEvent, isControllerEventWithType, isPitchBendEvent, pitchBendMidiEvent, } from "@signal-app/core";
import { clamp } from "lodash";
import { MIDIControlEvents } from "midifile-ts";
export var ValueEventType;
(function (ValueEventType) {
    ValueEventType.getEventFactory = (t) => (value) => {
        switch (t.type) {
            case "pitchBend":
                return pitchBendMidiEvent(0, 0, Math.round(value));
            case "controller":
                return controllerMidiEvent(0, 0, t.controllerType, Math.round(value));
        }
    };
    ValueEventType.getEventPredicate = (t) => {
        switch (t.type) {
            case "pitchBend":
                return isPitchBendEvent;
            case "controller":
                return isControllerEventWithType(t.controllerType);
        }
    };
    // range of the raw MIDI value
    ValueEventType.getValueRange = (t) => {
        switch (t.type) {
            case "pitchBend":
                return { min: 0, max: 0x4000 - 1 };
            case "controller":
                return { min: 0, max: 0x80 - 1 };
        }
    };
    // offset subtracted from the raw value to get the value shown to the user
    // (e.g. pitch bend 0x2000 and pan 0x40 are displayed as 0)
    const getDisplayOffset = (t) => {
        switch (t.type) {
            case "pitchBend":
                return 0x2000;
            case "controller":
                return t.controllerType === MIDIControlEvents.MSB_PAN ? 0x40 : 0;
        }
    };
    ValueEventType.toDisplayValue = (t, value) => value - getDisplayOffset(t);
    // converts a displayed value to a raw MIDI value, clamped to the valid range
    ValueEventType.fromDisplayValue = (t, value) => {
        const { min, max } = ValueEventType.getValueRange(t);
        return clamp(Math.round(value + getDisplayOffset(t)), min, max);
    };
    ValueEventType.getDisplayValueRange = (t) => {
        const { min, max } = ValueEventType.getValueRange(t);
        return { min: ValueEventType.toDisplayValue(t, min), max: ValueEventType.toDisplayValue(t, max) };
    };
    ValueEventType.equals = (item, other) => {
        switch (item.type) {
            case "pitchBend":
                return other.type === "pitchBend";
            case "controller":
                return (other.type === "controller" &&
                    item.controllerType === other.controllerType);
        }
    };
})(ValueEventType || (ValueEventType = {}));
//# sourceMappingURL=ValueEventType.js.map