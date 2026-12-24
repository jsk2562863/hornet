export var ArrangePoint;
(function (ArrangePoint) {
    function sub(v1, v2) {
        return {
            tick: v1.tick - v2.tick,
            trackIndex: v1.trackIndex - v2.trackIndex,
        };
    }
    ArrangePoint.sub = sub;
    function clamp(point, maxTrackIndex) {
        return {
            tick: Math.max(0, point.tick),
            trackIndex: Math.max(0, Math.min(maxTrackIndex, point.trackIndex)),
        };
    }
    ArrangePoint.clamp = clamp;
})(ArrangePoint || (ArrangePoint = {}));
//# sourceMappingURL=ArrangePoint.js.map