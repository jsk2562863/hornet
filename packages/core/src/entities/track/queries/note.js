import { flow } from "lodash";
import { filter } from "../../../helpers";
import { isNoteEvent } from "../../event";
import { getEventsByIds } from "./composed";
export const getNotesByIds = (ids) => flow(getEventsByIds(ids), filter(isNoteEvent));
//# sourceMappingURL=note.js.map