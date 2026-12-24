export declare function isNotNull<T>(a: T | null): a is T;
export declare function isNotUndefined<T>(a: T | undefined): a is T;
export declare function isNotNullOrUndefined<T>(a: T | null | undefined): a is T;
export declare const closedRange: (start: number, end: number, step: number) => number[];
export declare const map: <T, U>(fn: (item: T) => U) => (array: readonly T[]) => readonly U[];
export declare function filter<T, U extends T>(fn: (item: T) => item is U): (array: readonly T[]) => readonly U[];
export declare function filter<T>(fn: (item: T) => boolean): (array: readonly T[]) => readonly T[];
export declare function some<T>(fn: (item: T) => boolean): (array: readonly T[]) => boolean;
