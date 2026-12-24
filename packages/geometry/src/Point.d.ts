export interface Point {
    readonly x: number;
    readonly y: number;
}
export declare namespace Point {
    function sub(v1: Point, v2: Point): {
        x: number;
        y: number;
    };
    function add(v1: Point, v2: Point): {
        x: number;
        y: number;
    };
    const zero: {
        x: number;
        y: number;
    };
}
