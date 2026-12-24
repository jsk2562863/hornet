import { type TrackEvent } from "@signal-app/core";
export interface EventInputProp {
    type: "text" | "number";
    value: string;
}
export type EventValueUpdator = {
    update: (value: string) => Record<string, unknown> | null;
};
export type EventController = {
    name: string;
    gate?: EventInputProp & EventValueUpdator;
    value?: EventInputProp & EventValueUpdator;
};
export declare function getEventController<T extends TrackEvent>(e: T): EventController;
