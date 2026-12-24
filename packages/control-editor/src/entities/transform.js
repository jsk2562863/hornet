import { clamp } from "lodash";
export const controlEventToItem = (event) => ({
    id: event.id,
    tick: event.tick,
    value: event.value,
});
export const moveControlItem = (deltaTick, deltaValue, maxValue) => (item) => ({
    ...item,
    tick: Math.max(0, item.tick + deltaTick),
    value: clamp(item.value + deltaValue, 0, maxValue),
});
//# sourceMappingURL=transform.js.map