import { z } from "zod";
export declare const ArrangeEventsClipboardDataSchema: z.ZodObject<{
    type: z.ZodLiteral<"arrange_events">;
    events: z.ZodRecord<z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>, z.ZodArray<z.ZodAny>>;
    selectedTrackIndex: z.ZodNumber;
}, z.core.$strip>;
export type ArrangeEventsClipboardData = z.infer<typeof ArrangeEventsClipboardDataSchema>;
