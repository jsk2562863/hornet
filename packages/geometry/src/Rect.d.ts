import type { Point } from "./Point";
export interface Rect extends Point {
    readonly width: number;
    readonly height: number;
}
export declare namespace Rect {
    function containsPoint(rect: Rect, point: Point): boolean;
    function right(rect: Rect): number;
    function bottom(rect: Rect): number;
    function intersects(rectA: Rect, rectB: Rect): boolean;
    function containsRect(rectA: Rect, rectB: Rect): boolean;
    function br(rect: Rect): Point;
    function fromPoints(pointA: Point, pointB: Point): Rect;
    function fromPointWithSize(point: Point, size: number): Rect;
    function scale(rect: Rect, scaleX: number, scaleY: number): Rect;
    const zero: Rect;
    function move(rect: Rect, p: Point): Rect;
}
