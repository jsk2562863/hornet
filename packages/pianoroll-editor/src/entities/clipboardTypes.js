import { z } from "zod";
export const PianoNotesClipboardDataSchema = z.object({
    type: z.literal("piano_notes"),
    notes: z.array(z.any()), // NoteEvent[]
});
//# sourceMappingURL=clipboardTypes.js.map