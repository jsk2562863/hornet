export class Emitter {
    listeners = new Set();
    subscribe = (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };
    emit = (value) => {
        for (const listener of [...this.listeners]) {
            listener(value);
        }
    };
    get listenerCount() {
        return this.listeners.size;
    }
}
//# sourceMappingURL=emitter.js.map