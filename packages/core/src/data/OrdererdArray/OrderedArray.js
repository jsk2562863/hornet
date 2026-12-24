import { Emitter } from "@signal-app/observable";
/**
 * A class that efficiently maintains array order using a key extractor
 */
export class OrderedArray {
    array;
    keyExtractor;
    descending;
    generateId;
    lookupMap;
    transactionDepth = 0;
    pendingRemoved = [];
    pendingAdded = [];
    onChange = new Emitter();
    constructor(array, keyExtractor, descending = false, generateId = () => Math.random() * 1000000) {
        this.array = array;
        this.keyExtractor = keyExtractor;
        this.descending = descending;
        this.generateId = generateId;
        this.lookupMap = new Map(array.map((item) => [item.id, item]));
        this.sort();
    }
    getArray() {
        return this.array;
    }
    transaction(callback) {
        this.transactionDepth += 1;
        try {
            return callback();
        }
        finally {
            this.transactionDepth -= 1;
            if (this.transactionDepth === 0) {
                this.flushPendingChanges();
            }
        }
    }
    /**
     * Get an element by its id in O(1) time
     */
    get(id) {
        return this.lookupMap.get(id);
    }
    findInsertionIndex(element) {
        const elementKey = this.keyExtractor(element);
        let low = 0;
        let high = this.array.length - 1;
        while (low <= high) {
            const mid = Math.floor((low + high) / 2);
            const midKey = this.keyExtractor(this.array[mid]);
            let comparison;
            if (elementKey < midKey) {
                comparison = -1;
            }
            else if (elementKey > midKey) {
                comparison = 1;
            }
            else {
                comparison = 0;
            }
            if (this.descending) {
                comparison = -comparison;
            }
            if (comparison < 0) {
                high = mid - 1;
            }
            else if (comparison > 0) {
                low = mid + 1;
            }
            else {
                if ("id" in element && "id" in this.array[mid]) {
                    const idComparison = element.id - this.array[mid].id;
                    if (idComparison < 0) {
                        high = mid - 1;
                    }
                    else if (idComparison > 0) {
                        low = mid + 1;
                    }
                    else {
                        return mid;
                    }
                }
                else {
                    return mid;
                }
            }
        }
        return low;
    }
    add(element) {
        const insertionIndex = this.findInsertionIndex(element);
        this.array.splice(insertionIndex, 0, element);
        this.lookupMap.set(element.id, element);
        this.emitChange({ added: [element] });
        return this.array;
    }
    create(element) {
        const newElement = { ...element, id: this.generateId() };
        this.add(newElement);
        return newElement;
    }
    remove(id) {
        const obj = this.lookupMap.get(id);
        if (obj === undefined) {
            return this.array;
        }
        const index = this.array.indexOf(obj);
        if (index !== undefined) {
            this.array.splice(index, 1);
            this.lookupMap.delete(id);
            this.emitChange({ removed: [obj] });
        }
        return this.array;
    }
    update(id, updatedElement) {
        const obj = this.lookupMap.get(id);
        if (obj === undefined) {
            return this.array;
        }
        const index = this.array.indexOf(obj);
        if (index !== undefined) {
            const originalElement = this.array[index];
            this.array.splice(index, 1);
            const updatedItem = { ...originalElement, ...updatedElement };
            const newIndex = this.findInsertionIndex(updatedItem);
            this.array.splice(newIndex, 0, updatedItem);
            this.lookupMap.set(updatedItem.id, updatedItem);
            this.emitChange({ removed: [originalElement], added: [updatedItem] });
        }
        return this.array;
    }
    emitChange(change) {
        if (this.transactionDepth > 0) {
            if ("removed" in change) {
                this.pendingRemoved.push(...change.removed);
            }
            if ("added" in change) {
                this.pendingAdded.push(...change.added);
            }
            return;
        }
        this.onChange.emit(change);
    }
    flushPendingChanges() {
        if (this.pendingRemoved.length === 0 && this.pendingAdded.length === 0) {
            return;
        }
        this.onChange.emit({
            removed: this.pendingRemoved,
            added: this.pendingAdded,
        });
        this.pendingRemoved = [];
        this.pendingAdded = [];
    }
    sort() {
        this.array.sort((a, b) => {
            const keyA = this.keyExtractor(a);
            const keyB = this.keyExtractor(b);
            let comparison;
            if (keyA < keyB) {
                comparison = -1;
            }
            else if (keyA > keyB) {
                comparison = 1;
            }
            else {
                comparison = a.id - b.id;
            }
            return this.descending ? -comparison : comparison;
        });
    }
    serialize() {
        return {
            array: this.array,
            descending: this.descending,
            lookupMap: Array.from(this.lookupMap.values()),
        };
    }
}
export function deserializeOrderedArray(json) {
    const serialized = json;
    const source = [...(serialized.lookupMap ?? serialized.array ?? [])];
    return new OrderedArray(source, (item) => item.rowIndex, serialized.descending ?? false);
}
//# sourceMappingURL=OrderedArray.js.map