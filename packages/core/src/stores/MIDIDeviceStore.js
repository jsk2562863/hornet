import { ObservableValue } from "@signal-app/observable";
const STORAGE_KEY = "MIDIDeviceStore";
export class MIDIDeviceStore {
    _enabledOutputs = new ObservableValue({});
    _enabledInputs = new ObservableValue({});
    _isFactorySoundEnabled = new ObservableValue(true);
    _midiInputRouting = new ObservableValue("selectedTrack");
    constructor() {
        const persistedState = loadPersistedState();
        this._enabledOutputs.set(persistedState.enabledOutputs);
        this._enabledInputs.set(persistedState.enabledInputs);
        this._isFactorySoundEnabled.set(persistedState.isFactorySoundEnabled);
        this._midiInputRouting.set(persistedState.midiInputRouting);
        [
            this._enabledOutputs.onChanged,
            this._enabledInputs.onChanged,
            this._isFactorySoundEnabled.onChanged,
            this._midiInputRouting.onChanged,
        ].forEach((observable) => {
            observable.subscribe(() => {
                this.persistState();
            });
        });
    }
    get enabledOutputs() {
        return this._enabledOutputs.value;
    }
    set enabledOutputs(value) {
        this._enabledOutputs.set(value);
    }
    get onEnabledOutputsChanged() {
        return this._enabledOutputs.onChanged;
    }
    get enabledInputs() {
        return this._enabledInputs.value;
    }
    set enabledInputs(value) {
        this._enabledInputs.set(value);
    }
    get onEnabledInputsChanged() {
        return this._enabledInputs.onChanged;
    }
    get isFactorySoundEnabled() {
        return this._isFactorySoundEnabled.value;
    }
    set isFactorySoundEnabled(value) {
        this._isFactorySoundEnabled.set(value);
    }
    get onIsFactorySoundEnabledChanged() {
        return this._isFactorySoundEnabled.onChanged;
    }
    get midiInputRouting() {
        return this._midiInputRouting.value;
    }
    set midiInputRouting(value) {
        this._midiInputRouting.set(value);
    }
    get onMidiInputRoutingChanged() {
        return this._midiInputRouting.onChanged;
    }
    persistState() {
        savePersistedState({
            enabledOutputs: this.enabledOutputs,
            enabledInputs: this.enabledInputs,
            isFactorySoundEnabled: this.isFactorySoundEnabled,
            midiInputRouting: this.midiInputRouting,
        });
    }
    setInputEnable = (deviceId, enabled) => {
        this.enabledInputs = {
            ...this.enabledInputs,
            [deviceId]: enabled,
        };
    };
    setOutputEnable = (deviceId, enabled) => {
        this.enabledOutputs = {
            ...this.enabledOutputs,
            [deviceId]: enabled,
        };
    };
    setMidiInputRouting = (routing) => {
        this.midiInputRouting = routing;
    };
}
function savePersistedState(state) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
function loadPersistedState() {
    const defaultState = {
        enabledOutputs: {},
        enabledInputs: {},
        isFactorySoundEnabled: true,
        midiInputRouting: "selectedTrack",
    };
    try {
        const json = window.localStorage.getItem(STORAGE_KEY);
        if (json === null) {
            return defaultState;
        }
        const value = JSON.parse(json);
        return {
            enabledOutputs: value.enabledOutputs ?? defaultState.enabledOutputs,
            enabledInputs: value.enabledInputs ?? defaultState.enabledInputs,
            isFactorySoundEnabled: value.isFactorySoundEnabled ?? defaultState.isFactorySoundEnabled,
            midiInputRouting: value.midiInputRouting ?? defaultState.midiInputRouting,
        };
    }
    catch {
        return defaultState;
    }
}
//# sourceMappingURL=MIDIDeviceStore.js.map