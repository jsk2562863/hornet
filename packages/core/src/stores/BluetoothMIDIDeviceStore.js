import { ObservableValue } from "@signal-app/observable";
import { BLEMIDIDevice } from "web-ble-midi";
const STORAGE_KEY = "BluetoothMIDIDeviceStore";
export class BluetoothMIDIDeviceStore {
    midiInput;
    _inputs = new ObservableValue([]);
    _enabledInputs = new ObservableValue({});
    constructor(midiInput) {
        this.midiInput = midiInput;
        this._enabledInputs.set(loadEnabledInputs());
        this._enabledInputs.onChanged.subscribe(() => {
            this.persistEnabledInputs();
        });
    }
    get inputs() {
        return this._inputs.value;
    }
    set inputs(value) {
        this._inputs.set(value);
    }
    get onInputsChanged() {
        return this._inputs.onChanged;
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
    persistEnabledInputs() {
        saveEnabledInputs(this.enabledInputs);
    }
    async setInputEnable(deviceId, enabled) {
        const device = this.inputs.find((d) => d.id === deviceId);
        if (!device) {
            console.warn(`Device with id ${deviceId} not found`);
            return;
        }
        if (enabled && !device.isConnected()) {
            await device.connect();
            this.enabledInputs = {
                ...this.enabledInputs,
                [deviceId]: true,
            };
        }
        if (!enabled && device.isConnected()) {
            device.disconnect();
            this.enabledInputs = {
                ...this.enabledInputs,
                [deviceId]: false,
            };
        }
    }
    // 起動時に以前許可したデバイスへ自動再接続
    async autoConnect() {
        if (!navigator.bluetooth?.getDevices) {
            return;
        }
        let bluetoothDevices;
        try {
            bluetoothDevices = await navigator.bluetooth.getDevices();
        }
        catch {
            return;
        }
        for (const bluetoothDevice of bluetoothDevices) {
            const device = new BLEMIDIDevice(bluetoothDevice);
            this.registerDevice(device);
            if (this.enabledInputs[device.id]) {
                device.connect().catch((e) => {
                    console.warn(`Auto-connect failed for ${device.name}:`, e);
                });
            }
        }
    }
    registerDevice(device) {
        if (this.inputs.some((d) => d.id === device.id)) {
            return;
        }
        device.addEventListener("disconnect", () => {
            this.inputs = this.inputs.filter((d) => d.id !== device.id);
        });
        device.addEventListener("midimessage", (event) => {
            if (this.enabledInputs[device.id]) {
                this.midiInput.onMidiMessage({
                    data: event.message.message.slice(0),
                });
            }
        });
        this.inputs = [...this.inputs, device];
    }
}
function saveEnabledInputs(enabledInputs) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(enabledInputs));
}
function loadEnabledInputs() {
    try {
        const json = window.localStorage.getItem(STORAGE_KEY);
        if (json === null) {
            return {};
        }
        const value = JSON.parse(json);
        if (value !== null && typeof value === "object") {
            return value;
        }
    }
    catch {
        // Ignore invalid persisted data and fall back to defaults.
    }
    return {};
}
//# sourceMappingURL=BluetoothMIDIDeviceStore.js.map