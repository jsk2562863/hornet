import { Range } from "../entities";
export declare const isEventInRange: <T extends {
    tick: number;
}>(range: Range) => (e: T) => boolean;
export declare const isEventOverlapRange: <T extends {
    tick: number;
    duration?: number;
}>(range: Range) => (e: T) => boolean;
