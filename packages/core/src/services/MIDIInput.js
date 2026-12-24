import { deserializeSingleEvent, Stream } from "midifile-ts";
export class MIDIInput {
    midiDeviceStore;
    listeners = [];
    constructor(midiDeviceStore) {
        this.midiDeviceStore = midiDeviceStore;
    }
    connect(midiAccess) {
        for (const input of midiAccess.inputs.values()) {
            input.onmidimessage = (event) => {
                if (this.midiDeviceStore.enabledInputs[input.id]) {
                    const data = event.data;
                    if (data !== null) {
                        this.onMidiMessage?.({ data });
                    }
                }
            };
        }
    }
    onMidiMessage = (e) => {
        const stream = new Stream(e.data);
        const message = deserializeSingleEvent(stream);
        const event = { data: e.data, message };
        this.listeners.forEach((callback) => callback(event));
    };
    on(event, callback) {
        this.listeners.push(callback);
        return () => {
            this.off(event, callback);
        };
    }
    off(_event, callback) {
        this.listeners = this.listeners.filter((cb) => cb !== callback);
    }
}
//# sourceMappingURL=MIDIInput.js.map