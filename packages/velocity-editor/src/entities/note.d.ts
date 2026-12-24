export declare const updateVelocitiesLinear: <Note extends {
    tick: number;
    velocity: number;
}>(startTick: number, startValue: number, endTick: number, endValue: number) => (notes: readonly Note[]) => readonly Note[];
