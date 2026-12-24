import { z } from "zod";
export declare const ItemClipboardDataSchema: z.ZodObject<{
    id: z.ZodNumber;
    tick: z.ZodNumber;
    bpm: z.ZodNumber;
}, z.core.$strip>;
export declare const ClipboardDataSchema: z.ZodObject<{
    type: z.ZodLiteral<"tempo_events">;
    items: z.ZodArray<z.ZodObject<{
        id: z.ZodNumber;
        tick: z.ZodNumber;
        bpm: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type ClipboardData = z.infer<typeof ClipboardDataSchema>;
