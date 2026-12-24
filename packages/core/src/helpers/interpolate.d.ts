export type InterpolationPoint = {
    tick: number;
    value: number;
};
/**
 * Returns a function that maps a tick to the value on the curve from `from`
 * to `to`. `from.tick` may be greater than `to.tick` (e.g. a right-to-left
 * drag); `easing` is always applied in the direction from `from` to `to`.
 */
export declare const interpolate: (from: InterpolationPoint, to: InterpolationPoint, easing?: (t: number) => number) => (tick: number) => number;
