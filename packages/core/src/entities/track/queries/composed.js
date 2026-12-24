import { isNotUndefined } from "../../../helpers";
import { getEventById } from "./primitives";
export const getEventsByIds = (ids) => (events) => ids.map((id) => getEventById(id)(events)).filter(isNotUndefined);
//# sourceMappingURL=composed.js.map