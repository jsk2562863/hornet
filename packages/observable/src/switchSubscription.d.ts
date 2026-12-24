import type { Observable } from "./observable";
import type { Unsubscribe } from "./types";
type Subscribe<T = void> = Observable<T>["subscribe"];
export declare const switchSubscription: <Outer = void, Inner = void>(outerSubscribe: Subscribe<Outer>, getInnerSubscribe: () => Subscribe<Inner> | null | undefined) => (listener: (value: Inner) => void) => Unsubscribe;
export {};
