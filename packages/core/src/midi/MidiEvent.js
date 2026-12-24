/* factory */
export function midiEvent(deltaTime, type) {
    return {
        deltaTime,
        type,
    };
}
export function endOfTrackMidiEvent(deltaTime) {
    return {
        deltaTime,
        type: "meta",
        subtype: "endOfTrack",
    };
}
export function portPrefixMidiEvent(deltaTime, port) {
    return {
        deltaTime,
        type: "meta",
        subtype: "portPrefix",
        port,
    };
}
export function trackNameMidiEvent(deltaTime, text) {
    return {
        deltaTime,
        type: "meta",
        subtype: "trackName",
        text,
    };
}
// from bpm: SetTempoMidiEvent(t, 60000000 / bpm)
export function setTempoMidiEvent(deltaTime, microsecondsPerBeat) {
    return {
        deltaTime,
        type: "meta",
        subtype: "setTempo",
        microsecondsPerBeat,
    };
}
export function timeSignatureMidiEvent(deltaTime, numerator = 4, denominator = 4, metronome = 24, thirtyseconds = 8) {
    return {
        deltaTime,
        type: "meta",
        subtype: "timeSignature",
        numerator,
        denominator,
        metronome,
        thirtyseconds,
    };
}
// channel events
export function noteOnMidiEvent(deltaTime, channel, noteNumber, velocity) {
    return {
        deltaTime,
        type: "channel",
        subtype: "noteOn",
        channel,
        noteNumber,
        velocity,
    };
}
export function noteOffMidiEvent(deltaTime, channel, noteNumber, velocity = 0) {
    return {
        deltaTime,
        type: "channel",
        subtype: "noteOff",
        channel,
        noteNumber,
        velocity,
    };
}
export function pitchBendMidiEvent(deltaTime, channel, value) {
    return {
        deltaTime,
        type: "channel",
        subtype: "pitchBend",
        channel,
        value,
    };
}
export function programChangeMidiEvent(deltaTime, channel, value) {
    return {
        deltaTime,
        type: "channel",
        subtype: "programChange",
        channel,
        value,
    };
}
// controller events
export function controllerMidiEvent(deltaTime, channel, controllerType, value) {
    return {
        deltaTime,
        type: "channel",
        subtype: "controller",
        channel,
        controllerType,
        value,
    };
}
export function modulationMidiEvent(deltaTime, channel, value) {
    return controllerMidiEvent(deltaTime, channel, 0x01, value);
}
export function volumeMidiEvent(deltaTime, channel, value) {
    return controllerMidiEvent(deltaTime, channel, 0x07, value);
}
export function panMidiEvent(deltaTime, channel, value) {
    return controllerMidiEvent(deltaTime, channel, 0x0a, value);
}
export function expressionMidiEvent(deltaTime, channel, value) {
    return controllerMidiEvent(deltaTime, channel, 0x0b, value);
}
export function resetAllMidiEvent(deltaTime, channel) {
    return controllerMidiEvent(deltaTime, channel, 121, 0);
}
export function sequencerSpecificEvent(deltaTime, data) {
    return {
        type: "meta",
        subtype: "sequencerSpecific",
        deltaTime,
        data,
    };
}
// Control Change
export function controlChangeEvents(deltaTime, channel, rpnMsb, rpnLsb, dataMsb, dataLsb) {
    const rpn = [
        controllerMidiEvent(deltaTime, channel, 101, rpnMsb),
        controllerMidiEvent(0, channel, 100, rpnLsb),
    ];
    const data = [];
    if (dataMsb !== undefined) {
        data.push(controllerMidiEvent(0, channel, 6, dataMsb));
    }
    if (dataLsb !== undefined) {
        data.push(controllerMidiEvent(0, channel, 38, dataLsb));
    }
    return [...rpn, ...data];
}
// value: 0 - 24 (半音 / Half sound)
export function pitchbendSensitivityEvents(deltaTime, channel, value = 2) {
    return controlChangeEvents(deltaTime, channel, 0, 0, value);
}
// value: -8192 - 8191
export function masterFineTuningEvents(deltaTime, channel, value = 0) {
    const s = value + 0x2000;
    const m = Math.floor(s / 0x80);
    const l = s - m * 0x80;
    return controlChangeEvents(deltaTime, channel, 0, 1, m, l);
}
// value: -24 - 24
export function masterCoarceTuningEvents(deltaTime, channel, value = 0) {
    return controlChangeEvents(deltaTime, channel, 0, 2, value + 64);
}
//# sourceMappingURL=MidiEvent.js.map