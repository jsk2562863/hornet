import { flow } from "lodash";
import { toNotesClipboardData } from "../entities";
import { getNotesByIds } from "./queries";
export const getNotesClipboardData = (noteIds, startTick) => flow(getNotesByIds(noteIds), toNotesClipboardData(startTick));
//# sourceMappingURL=clipboard.js.map