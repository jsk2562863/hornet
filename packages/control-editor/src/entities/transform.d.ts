import type { ControlEvent } from "./ControlEvent";
import type { ControlItem } from "./ControlItem";
export declare const controlEventToItem: (event: ControlEvent) => ControlItem;
export declare const moveControlItem: (deltaTick: number, deltaValue: number, maxValue: number) => (item: ControlItem) => ControlItem;
