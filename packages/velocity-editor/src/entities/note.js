import { isEventInRange, Range } from "@signal-app/core";
// update velocities of notes in the specified range using linear interpolation
export const updateVelocitiesLinear = (startTick, startValue, endTick, endValue) => (notes) => {
    const minTick = Math.min(startTick, endTick);
    const maxTick = Math.max(startTick, endTick);
    const minValue = Math.min(startValue, endValue);
    const maxValue = Math.max(startValue, endValue);
    const getValue = (tick) => Math.floor(Math.min(maxValue, Math.max(minValue, ((tick - startTick) / (endTick - startTick)) *
        (endValue - startValue) +
        startValue)));
    const eventsToUpdate = notes.filter(isEventInRange(Range.create(minTick, maxTick)));
    return eventsToUpdate.map((e) => ({
        ...e,
        velocity: getValue(e.tick),
    }));
};
//# sourceMappingURL=note.js.map