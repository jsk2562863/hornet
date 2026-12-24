import type { Unsubscribe } from "./types";
type Subscribe = (listener: () => void) => Unsubscribe;
export declare const combineSubscription: (subscribes: readonly Subscribe[]) => (listener: () => void) => Unsubscribe;
export {};
