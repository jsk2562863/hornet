import type { Range } from "../geometry/Range";
import { Measure } from "../measure/Measure";
export interface Beat {
    readonly measure: number;
    readonly beat: number;
    readonly tick: number;
}
export declare namespace Beat {
    const createInRange: (allMeasures: Measure[], timebase: number, tickRange: Range) => Beat[];
}
