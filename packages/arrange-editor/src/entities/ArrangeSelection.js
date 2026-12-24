export var ArrangeSelection;
(function (ArrangeSelection) {
    function fromPoints(start, end, quantizer, maxTrackIndex) {
        const startSelection = ArrangeSelection.fromPoint(start, quantizer);
        const endSelection = ArrangeSelection.fromPoint(end, quantizer);
        return ArrangeSelection.clamp(ArrangeSelection.union(startSelection, endSelection), maxTrackIndex);
    }
    ArrangeSelection.fromPoints = fromPoints;
    ArrangeSelection.fromPoint = (point, { quantizeFloor, quantizeCeil, }) => {
        const fromTick = quantizeFloor(point.tick);
        const toTick = quantizeCeil(point.tick);
        return {
            fromTick,
            toTick,
            fromTrackIndex: Math.floor(point.trackIndex),
            toTrackIndex: Math.floor(point.trackIndex) + 1,
        };
    };
    ArrangeSelection.union = (a, b) => {
        return {
            fromTick: Math.min(a.fromTick, b.fromTick),
            toTick: Math.max(a.toTick, b.toTick),
            fromTrackIndex: Math.min(a.fromTrackIndex, b.fromTrackIndex),
            toTrackIndex: Math.max(a.toTrackIndex, b.toTrackIndex),
        };
    };
    ArrangeSelection.clamp = (selection, maxTrackIndex) => ({
        fromTick: Math.max(0, selection.fromTick),
        toTick: Math.max(0, selection.toTick),
        fromTrackIndex: Math.min(maxTrackIndex, Math.max(0, selection.fromTrackIndex)),
        toTrackIndex: Math.min(maxTrackIndex, Math.max(0, selection.toTrackIndex)),
    });
    ArrangeSelection.moved = (selection, delta) => ({
        fromTick: selection.fromTick + delta.tick,
        toTick: selection.toTick + delta.tick,
        fromTrackIndex: selection.fromTrackIndex + delta.trackIndex,
        toTrackIndex: selection.toTrackIndex + delta.trackIndex,
    });
    function start(selection) {
        return {
            tick: selection.fromTick,
            trackIndex: selection.fromTrackIndex,
        };
    }
    ArrangeSelection.start = start;
    function end(selection) {
        return {
            tick: selection.toTick,
            trackIndex: selection.toTrackIndex,
        };
    }
    ArrangeSelection.end = end;
})(ArrangeSelection || (ArrangeSelection = {}));
//# sourceMappingURL=ArrangeSelection.js.map