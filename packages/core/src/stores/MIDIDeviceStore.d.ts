import { type Observable } from "@signal-app/observable";
type MIDIInputRouting = "selectedTrack" | "channelRouting";
export declare class MIDIDeviceStore {
    private readonly _enabledOutputs;
    private readonly _enabledInputs;
    private readonly _isFactorySoundEnabled;
    private readonly _midiInputRouting;
    constructor();
    get enabledOutputs(): Record<string, boolean>;
    private set enabledOutputs(value);
    get onEnabledOutputsChanged(): Observable;
    get enabledInputs(): Record<string, boolean>;
    private set enabledInputs(value);
    get onEnabledInputsChanged(): Observable;
    get isFactorySoundEnabled(): boolean;
    set isFactorySoundEnabled(value: boolean);
    get onIsFactorySoundEnabledChanged(): Observable;
    get midiInputRouting(): MIDIInputRouting;
    private set midiInputRouting(value);
    get onMidiInputRoutingChanged(): Observable;
    private persistState;
    setInputEnable: (deviceId: string, enabled: boolean) => void;
    setOutputEnable: (deviceId: string, enabled: boolean) => void;
    setMidiInputRouting: (routing: "selectedTrack" | "channelRouting") => void;
}
export {};
