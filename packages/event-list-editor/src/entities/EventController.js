import { bpmToUSecPerBeat, uSecPerBeatToBPM, } from "@signal-app/core";
import { clamp, flow } from "lodash";
import { MIDIControlEventNames } from "midifile-ts";
export function getEventController(e) {
    switch (e.type) {
        case "channel":
            switch (e.subtype) {
                case "controller":
                    return {
                        name: controllerTypeString(e.controllerType) ?? `CC${e.controllerType}`,
                        value: {
                            type: "number",
                            value: e.value.toFixed(0),
                            update: intConverter(0, 127, (value) => ({ value })),
                        },
                    };
                case "note":
                    return {
                        name: "Note",
                        value: {
                            type: "number",
                            value: e.velocity.toFixed(0),
                            update: intConverter(1, 127, (velocity) => ({ velocity })),
                        },
                        gate: {
                            type: "number",
                            value: e.duration.toFixed(0),
                            update: intConverter(0, Infinity, (duration) => ({ duration })),
                        },
                    };
                case "programChange":
                    return {
                        name: "Program Change",
                        value: {
                            type: "number",
                            value: e.value.toFixed(0),
                            update: intConverter(0, 127, (value) => ({ value })),
                        },
                    };
                case "pitchBend":
                    return {
                        name: "Pitch Bend",
                        value: {
                            type: "number",
                            value: e.value.toFixed(0),
                            update: intConverter(0, 16384, (value) => ({ value })),
                        },
                    };
                default:
                    return { name: e.subtype };
            }
        case "meta":
            switch (e.subtype) {
                case "trackName":
                    return {
                        name: "Track Name",
                        value: {
                            type: "text",
                            value: e.text,
                            update: (text) => ({ text }),
                        },
                    };
                case "midiChannelPrefix":
                    return {
                        name: "MIDI Channel Prefix",
                        value: {
                            type: "number",
                            value: e.value.toFixed(0),
                            update: intConverter(0, 127, (channel) => ({ channel })),
                        },
                    };
                case "setTempo":
                    return {
                        name: "Tempo",
                        value: {
                            type: "number",
                            value: uSecPerBeatToBPM(e.microsecondsPerBeat).toFixed(3),
                            update: flow(parseInt, createClamp(1, 512), bpmToUSecPerBeat, Math.floor, nanToNull, optional((microsecondsPerBeat) => ({ microsecondsPerBeat }))),
                        },
                    };
                default:
                    return { name: e.subtype };
            }
        case "dividedSysEx":
        case "sysEx":
            return { name: e.type };
        default:
            return { name: "Unknown" };
    }
}
function controllerTypeString(controllerType) {
    return MIDIControlEventNames[controllerType];
}
const nanToNull = (value) => {
    if (Number.isNaN(value)) {
        return null;
    }
    return value;
};
const createClamp = (min, max) => (value) => clamp(value, min, max);
const optional = (fn) => (value) => {
    if (value === null) {
        return null;
    }
    return fn(value);
};
const intConverter = (minValue, maxValue, fn) => flow(parseInt, createClamp(minValue, maxValue), nanToNull, optional(fn));
//# sourceMappingURL=EventController.js.map