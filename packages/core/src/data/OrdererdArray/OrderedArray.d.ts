import { Emitter } from "@signal-app/observable";
export type DeserializedOrderedItem = {
    id: number;
    rowIndex?: number;
    [key: string]: unknown;
};
export type SerializedOrderedArray<T> = {
    array?: T[];
    descending?: boolean;
    lookupMap?: T[];
};
/**
 * A class that efficiently maintains array order using a key extractor
 */
export declare class OrderedArray<T extends {
    id: number;
}, K extends number | string = number> {
    readonly array: T[];
    private readonly keyExtractor;
    private readonly descending;
    private readonly generateId;
    private readonly lookupMap;
    private transactionDepth;
    private pendingRemoved;
    private pendingAdded;
    readonly onChange: Emitter<{
        removed: T[];
    } | {
        added: T[];
    } | {
        removed: T[];
        added: T[];
    }>;
    constructor(array: T[], keyExtractor: (item: T) => K, descending?: boolean, generateId?: () => number);
    getArray(): readonly T[];
    transaction<R>(callback: () => R): R;
    /**
     * Get an element by its id in O(1) time
     */
    get(id: number): T | undefined;
    private findInsertionIndex;
    add(element: T): ReadonlyArray<T>;
    create(element: Omit<T, "id">): T;
    remove(id: number): ReadonlyArray<T>;
    update(id: number, updatedElement: Partial<T>): ReadonlyArray<T>;
    private emitChange;
    private flushPendingChanges;
    private sort;
    serialize(): SerializedOrderedArray<T>;
}
export declare function deserializeOrderedArray(json: unknown): OrderedArray<DeserializedOrderedItem, number>;
