import { map } from "@signal-app/core";
import { flow } from "lodash";
import { moveEvent, } from "../entities";
import { addNotes } from "./mutations";
export const addClipboardNotes = (data, tick) => (editor) => flow(map(moveEvent(tick)), addNotes(editor))(data.notes);
//# sourceMappingURL=clipboard.js.map