const MINUTE = 60 * 1000000;
export function uSecPerBeatToBPM(microsecondsPerBeat) {
    return MINUTE / microsecondsPerBeat;
}
export function bpmToUSecPerBeat(bpm) {
    return MINUTE / bpm;
}
export function tickToMillisec(tick, bpm, timebase) {
    return (tick / (timebase / 60) / bpm) * 1000;
}
//# sourceMappingURL=bpm.js.map