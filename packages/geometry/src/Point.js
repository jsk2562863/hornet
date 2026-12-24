export var Point;
(function (Point) {
    function sub(v1, v2) {
        return {
            x: v1.x - v2.x,
            y: v1.y - v2.y,
        };
    }
    Point.sub = sub;
    function add(v1, v2) {
        return {
            x: v1.x + v2.x,
            y: v1.y + v2.y,
        };
    }
    Point.add = add;
    Point.zero = { x: 0, y: 0 };
})(Point || (Point = {}));
//# sourceMappingURL=Point.js.map