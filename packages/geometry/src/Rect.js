export var Rect;
(function (Rect) {
    function containsPoint(rect, point) {
        return (point.x >= rect.x &&
            point.x <= rect.x + rect.width &&
            point.y >= rect.y &&
            point.y <= rect.y + rect.height);
    }
    Rect.containsPoint = containsPoint;
    function right(rect) {
        return rect.x + rect.width;
    }
    Rect.right = right;
    function bottom(rect) {
        return rect.y + rect.height;
    }
    Rect.bottom = bottom;
    function intersects(rectA, rectB) {
        return (right(rectA) > rectB.x &&
            right(rectB) > rectA.x &&
            bottom(rectA) > rectB.y &&
            bottom(rectB) > rectA.y);
    }
    Rect.intersects = intersects;
    function containsRect(rectA, rectB) {
        return (Rect.containsPoint(rectA, rectB) && Rect.containsPoint(rectA, br(rectB)));
    }
    Rect.containsRect = containsRect;
    function br(rect) {
        return {
            x: right(rect),
            y: bottom(rect),
        };
    }
    Rect.br = br;
    function fromPoints(pointA, pointB) {
        const x1 = Math.min(pointA.x, pointB.x);
        const x2 = Math.max(pointA.x, pointB.x);
        const y1 = Math.min(pointA.y, pointB.y);
        const y2 = Math.max(pointA.y, pointB.y);
        return {
            x: x1,
            y: y1,
            width: x2 - x1,
            height: y2 - y1,
        };
    }
    Rect.fromPoints = fromPoints;
    function fromPointWithSize(point, size) {
        return {
            x: point.x - size / 2,
            y: point.y - size / 2,
            width: size,
            height: size,
        };
    }
    Rect.fromPointWithSize = fromPointWithSize;
    function scale(rect, scaleX, scaleY) {
        return {
            x: rect.x * scaleX,
            y: rect.y * scaleY,
            width: rect.width * scaleX,
            height: rect.height * scaleY,
        };
    }
    Rect.scale = scale;
    Rect.zero = { x: 0, y: 0, width: 0, height: 0 };
    function move(rect, p) {
        return {
            x: rect.x + p.x,
            y: rect.y + p.y,
            width: rect.width,
            height: rect.height,
        };
    }
    Rect.move = move;
})(Rect || (Rect = {}));
//# sourceMappingURL=Rect.js.map