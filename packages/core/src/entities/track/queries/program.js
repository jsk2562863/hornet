import { flow } from "lodash";
import { some } from "../../../helpers";
import { isProgramChangeEvent } from "../../event";
import { getAll } from "./primitives";
export const findProgramChangeEventAtOrBefore = (tick) => (events) => {
    let found;
    for (const event of events) {
        if (!isProgramChangeEvent(event) || event.tick > tick) {
            continue;
        }
        if (found === undefined || event.tick >= found.tick) {
            found = event;
        }
    }
    return found;
};
export const getProgramChangeEventAtOrBefore = (tick) => flow(getAll(), findProgramChangeEventAtOrBefore(tick));
export const hasProgramChangeEventAfter = (tick) => flow(getAll(), some((event) => isProgramChangeEvent(event) && event.tick > tick));
//# sourceMappingURL=program.js.map