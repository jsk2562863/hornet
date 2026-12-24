export interface ArrangePoint {
    readonly tick: number;
    readonly trackIndex: number;
}
export declare namespace ArrangePoint {
    function sub(v1: ArrangePoint, v2: ArrangePoint): {
        tick: number;
        trackIndex: number;
    };
    function clamp(point: ArrangePoint, maxTrackIndex: number): {
        tick: number;
        trackIndex: number;
    };
}
