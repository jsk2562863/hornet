import type { Observable } from "./observable";
export declare class ObservableValue<T> {
    private currentValue;
    private readonly emitter;
    constructor(currentValue: T);
    get value(): T;
    get onChanged(): Observable;
    set(value: T): void;
}
