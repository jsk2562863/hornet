import { type Observable } from "@signal-app/observable";
import { BLEMIDIDevice } from "web-ble-midi";
import type { MIDIInput } from "../services/MIDIInput";
export declare class BluetoothMIDIDeviceStore {
    private readonly midiInput;
    private readonly _inputs;
    private readonly _enabledInputs;
    constructor(midiInput: MIDIInput);
    get inputs(): BLEMIDIDevice[];
    private set inputs(value);
    get onInputsChanged(): Observable;
    get enabledInputs(): Record<string, boolean>;
    private set enabledInputs(value);
    get onEnabledInputsChanged(): Observable;
    private persistEnabledInputs;
    setInputEnable(deviceId: string, enabled: boolean): Promise<void>;
    autoConnect(): Promise<void>;
    registerDevice(device: BLEMIDIDevice): void;
}
