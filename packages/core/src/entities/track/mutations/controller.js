import { getControllerEventWithType } from "../../event/selectors";
import { updateOrAdd } from "./composed";
const setControllerValue = (controllerType, tick, value) => updateOrAdd(getControllerEventWithType(controllerType, tick), {
    type: "channel",
    subtype: "controller",
    controllerType,
    tick: 0,
    value,
});
export const setVolume = (value, tick) => setControllerValue(7, tick, value);
export const setPan = (value, tick) => setControllerValue(10, tick, value);
//# sourceMappingURL=controller.js.map