import type { ArrangePoint } from "./ArrangePoint";
export interface ArrangeSelection {
    readonly fromTick: number;
    readonly fromTrackIndex: number;
    readonly toTick: number;
    readonly toTrackIndex: number;
}
export declare namespace ArrangeSelection {
    function fromPoints(start: ArrangePoint, end: ArrangePoint, quantizer: {
        quantizeFloor(tick: number): number;
        quantizeCeil(tick: number): number;
    }, maxTrackIndex: number): ArrangeSelection;
    const fromPoint: (point: ArrangePoint, { quantizeFloor, quantizeCeil, }: {
        quantizeFloor(tick: number): number;
        quantizeCeil(tick: number): number;
    }) => ArrangeSelection;
    const union: (a: ArrangeSelection, b: ArrangeSelection) => ArrangeSelection;
    const clamp: (selection: ArrangeSelection, maxTrackIndex: number) => ArrangeSelection;
    const moved: (selection: ArrangeSelection, delta: ArrangePoint) => ArrangeSelection;
    function start(selection: ArrangeSelection): ArrangePoint;
    function end(selection: ArrangeSelection): ArrangePoint;
}
