/**
 * A half-open interval `[start, end)`. `start <= end` must always hold:
 * never pass a possibly-reversed tuple as a Range, even to a function that
 * would normalize it. Use `Range.fromUnordered` to build one from two
 * unordered values, and use explicit start/end points (not Ranges) when the
 * direction matters.
 */
export type Range = readonly [number, number];
export declare namespace Range {
    function fromUnordered(a: number, b: number): Range;
    function fromLength(start: number, length: number): Range;
    function create(start: number, end: number): Range;
    function point(value: number): Range;
    function contains(range: Range, value: number): boolean;
    function intersects(a: Range, b: Range): boolean;
    function clamp(range: Range, value: number): number;
}
