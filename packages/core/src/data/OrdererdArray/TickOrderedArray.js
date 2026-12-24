import { OrderedArray, } from "./OrderedArray";
export class TickOrderedArray extends OrderedArray {
    lastEventId = 0;
    constructor(array = [], descending = false) {
        super(array, (item) => item.tick, descending, () => this.lastEventId++);
    }
    serialize() {
        return {
            ...super.serialize(),
            lastEventId: this.lastEventId,
        };
    }
    restoreLastEventId(lastEventId) {
        this.lastEventId = lastEventId;
    }
}
export function deserializeTickOrderedArray(json) {
    const serialized = json;
    const source = [...(serialized.lookupMap ?? serialized.array ?? [])];
    const array = new TickOrderedArray(source, serialized.descending ?? false);
    array.restoreLastEventId(serialized.lastEventId ?? 0);
    return array;
}
//# sourceMappingURL=TickOrderedArray.js.map