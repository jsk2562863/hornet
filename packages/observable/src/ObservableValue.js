import { Emitter } from "./emitter";
export class ObservableValue {
    currentValue;
    emitter = new Emitter();
    constructor(currentValue) {
        this.currentValue = currentValue;
    }
    get value() {
        return this.currentValue;
    }
    get onChanged() {
        return this.emitter;
    }
    set(value) {
        if (this.currentValue === value) {
            return;
        }
        this.currentValue = value;
        this.emitter.emit();
    }
}
//# sourceMappingURL=ObservableValue.js.map