import type { EventController } from "./EventController";
export interface EventListItem {
    id: number;
    tick: number;
    controller: EventController;
}
