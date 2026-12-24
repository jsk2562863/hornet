import { type AnyEvent } from "midifile-ts";
import type { MIDIDeviceStore } from "../stores/MIDIDeviceStore";
export interface MIDIInputEvent {
    message: AnyEvent;
}
interface MIDIMessageEvent {
    data: Uint8Array;
}
export declare class MIDIInput {
    private readonly midiDeviceStore;
    private listeners;
    constructor(midiDeviceStore: MIDIDeviceStore);
    connect(midiAccess: MIDIAccess): void;
    readonly onMidiMessage: (e: MIDIMessageEvent) => void;
    on(event: "midiMessage", callback: (e: MIDIInputEvent) => void): () => void;
    off(_event: "midiMessage", callback: (e: MIDIInputEvent) => void): void;
}
export {};
