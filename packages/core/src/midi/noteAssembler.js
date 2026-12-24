import { noteOffMidiEvent, noteOnMidiEvent } from "../midi/MidiEvent";
/**

  assemble noteOn and noteOff to single note event to append duration

 */
export function assemble(events) {
    const noteOnEvents = [];
    function findNoteOn(noteOff) {
        const i = noteOnEvents.findIndex((e) => {
            return e.noteNumber === noteOff.noteNumber;
        });
        if (i < 0) {
            return null;
        }
        const e = noteOnEvents[i];
        noteOnEvents.splice(i, 1);
        return e;
    }
    const result = [];
    events.forEach((e) => {
        if ("subtype" in e) {
            switch (e.subtype) {
                case "noteOn":
                    noteOnEvents.push(e);
                    break;
                case "noteOff": {
                    const noteOn = findNoteOn(e);
                    if (noteOn != null) {
                        const note = {
                            ...noteOn,
                            subtype: "note",
                            id: -1,
                            tick: noteOn.tick,
                            duration: e.tick - noteOn.tick,
                        };
                        result.push(note);
                    }
                    break;
                }
                default:
                    result.push(e);
                    break;
            }
        }
        else {
            result.push(e);
        }
    });
    return result;
}
// separate note to noteOn + noteOff
export function deassemble(e) {
    if ("subtype" in e && e.subtype === "note") {
        // biome-ignore lint/suspicious/noExplicitAny: ignore
        const channel = e["channel"] ?? -1;
        const noteOn = noteOnMidiEvent(0, channel, e.noteNumber, e.velocity);
        const noteOff = noteOffMidiEvent(0, channel, e.noteNumber);
        return [
            { ...noteOn, tick: e.tick },
            { ...noteOff, tick: e.tick + e.duration },
        ];
    }
    else {
        return [e];
    }
}
//# sourceMappingURL=noteAssembler.js.map