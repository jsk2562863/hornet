import { type DeserializedOrderedItem, OrderedArray, type SerializedOrderedArray } from "./OrderedArray";
export type DeserializedTickOrderedItem = DeserializedOrderedItem & {
    tick: number;
};
export type SerializedTickOrderedArray<T> = SerializedOrderedArray<T> & {
    lastEventId?: number;
};
export declare class TickOrderedArray<T extends {
    id: number;
    tick: number;
}> extends OrderedArray<T, number> {
    private lastEventId;
    constructor(array?: T[], descending?: boolean);
    serialize(): {
        lastEventId: number;
        array?: T[];
        descending?: boolean;
        lookupMap?: T[];
    };
    restoreLastEventId(lastEventId: number): void;
}
export declare function deserializeTickOrderedArray(json: unknown): TickOrderedArray<DeserializedTickOrderedItem>;
