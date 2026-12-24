import { isDevelopment } from "../../helpers/isDevelopment";
export var Range;
(function (Range) {
    function fromUnordered(a, b) {
        return [Math.min(a, b), Math.max(a, b)];
    }
    Range.fromUnordered = fromUnordered;
    function fromLength(start, length) {
        return [start, start + length];
    }
    Range.fromLength = fromLength;
    function create(start, end) {
        if (isDevelopment() && start > end) {
            throw new Error(`Range.create requires start <= end, but got start=${start}, end=${end}`);
        }
        return [start, end];
    }
    Range.create = create;
    function point(value) {
        return [value, value];
    }
    Range.point = point;
    function contains(range, value) {
        const [start, end] = range;
        return start <= value && value < end;
    }
    Range.contains = contains;
    function intersects(a, b) {
        const [startA, endA] = a;
        const [startB, endB] = b;
        return startA < endB && startB < endA;
    }
    Range.intersects = intersects;
    function clamp(range, value) {
        const [start, end] = range;
        return Math.min(Math.max(start, value), end);
    }
    Range.clamp = clamp;
})(Range || (Range = {}));
//# sourceMappingURL=Range.js.map