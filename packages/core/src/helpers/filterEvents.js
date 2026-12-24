import { Range } from "../entities";
export const isEventInRange = (range) => (e) => Range.contains(range, e.tick);
export const isEventOverlapRange = (range) => (e) => {
    if ("duration" in e && typeof e.duration === "number") {
        return Range.intersects(range, Range.fromLength(e.tick, e.duration));
    }
    return Range.contains(range, e.tick);
};
//# sourceMappingURL=filterEvents.js.map