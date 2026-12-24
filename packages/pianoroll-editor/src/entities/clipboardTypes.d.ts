import { z } from "zod";
export declare const PianoNotesClipboardDataSchema: z.ZodObject<{
    type: z.ZodLiteral<"piano_notes">;
    notes: z.ZodArray<z.ZodAny>;
}, z.core.$strip>;
export type PianoNotesClipboardData = z.infer<typeof PianoNotesClipboardDataSchema>;
