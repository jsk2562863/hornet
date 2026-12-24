import type { vec4 } from "gl-matrix";
export interface TrackColor {
    readonly red: number;
    readonly green: number;
    readonly blue: number;
    readonly alpha: number;
}
export declare const trackColorToCSSColor: (color: TrackColor) => string;
export declare const trackColorToVec4: (color: TrackColor) => vec4;
