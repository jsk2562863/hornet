import type { Observable } from "./observable";
export declare class Emitter<T = void> implements Observable<T> {
    private listeners;
    subscribe: (listener: (value: T) => void) => () => boolean;
    emit: (value: T) => void;
    get listenerCount(): number;
}
