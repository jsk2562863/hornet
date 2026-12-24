import { z } from "zod";
export declare const ItemClipboardDataSchema: z.ZodObject<{
    id: z.ZodNumber;
    tick: z.ZodNumber;
    value: z.ZodNumber;
}, z.core.$strip>;
export declare const ValueEventTypeSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"pitchBend">;
}, z.core.$strip>, z.ZodObject<{
    type: z.ZodLiteral<"controller">;
    controllerType: z.ZodNumber;
}, z.core.$strip>], "type">;
export declare const ClipboardDataSchema: z.ZodObject<{
    type: z.ZodLiteral<"control_events">;
    valueEventType: z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"pitchBend">;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"controller">;
        controllerType: z.ZodNumber;
    }, z.core.$strip>], "type">;
    events: z.ZodArray<z.ZodObject<{
        id: z.ZodNumber;
        tick: z.ZodNumber;
        value: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>;
export type ClipboardData = z.infer<typeof ClipboardDataSchema>;
