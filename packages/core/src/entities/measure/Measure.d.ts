import type { Beat } from "../beat/Beat";
import type { Range } from "../geometry/Range";
interface TimeSignature {
    readonly tick: number;
    readonly numerator: number;
    readonly denominator: number;
}
export interface Measure extends TimeSignature {
    measure: number;
}
export declare namespace Measure {
    function fromTimeSignatures(events: TimeSignature[], timebase: number): Measure[];
    const getMBTString: (measures: Measure[], tick: number, ticksPerBeat: number, formatter?: typeof defaultMBTFormatter) => string;
    const getMeasuresInRange: (measures: Measure[], tickRange: Range) => Measure[];
    function getMeasureStart(measures: readonly Measure[], tick: number, timebase: number): {
        tick: number;
        duration: number;
        ticksPerBeat: number;
        eventTick: number;
        numerator: number;
    };
    /**
     * Returns the tick one measure before the specified tick
     *
     * If the tick is already at the beginning of a measure, it returns the tick of the previous measure
     *
     * To prevent the inability to rewind during playback,
     * if the position has not advanced more than 1 beat from the beginning of the measure,
     * rewind further to the previous measure
     */
    function getPreviousMeasureTick(measures: Measure[], position: number, timebase: number): number;
    function getNextMeasureTick(measures: Measure[], position: number, timebase: number): number;
}
declare function defaultMBTFormatter(mbt: Beat): string;
export {};
