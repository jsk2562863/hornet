const filesStoreName = "files";
const catalogStoreName = "catalog";
const catalogKey = 0;
export class IndexedDBStorage {
    dbName;
    version;
    db = null;
    constructor(dbName, version) {
        this.dbName = dbName;
        this.version = version;
    }
    async init() {
        this.db = await this.openDatabase();
    }
    openDatabase() {
        return new Promise((resolve, reject) => {
            const openDBRequest = indexedDB.open(this.dbName, this.version);
            openDBRequest.onsuccess = () => resolve(openDBRequest.result);
            openDBRequest.onupgradeneeded = () => {
                const db = openDBRequest.result;
                if (!db.objectStoreNames.contains(filesStoreName)) {
                    db.createObjectStore(filesStoreName, {
                        autoIncrement: true,
                    });
                }
                if (!db.objectStoreNames.contains(catalogStoreName)) {
                    db.createObjectStore(catalogStoreName);
                }
            };
            openDBRequest.onerror = () => reject(openDBRequest.error);
        });
    }
    async getCatalog() {
        if (!this.db) {
            throw new Error("Database not initialized");
        }
        const transaction = this.db.transaction(catalogStoreName, "readonly");
        const store = transaction.objectStore(catalogStoreName);
        const request = store.get(catalogKey);
        const result = await requestToPromise(request);
        return result ?? { files: {} };
    }
    async setCatalog(catalog) {
        if (!this.db) {
            throw new Error("Database not initialized");
        }
        const transaction = this.db.transaction(catalogStoreName, "readwrite");
        const store = transaction.objectStore(catalogStoreName);
        const request = store.put(catalog, catalogKey);
        await requestToPromise(request);
    }
    async updateCatalog(update) {
        const currentCatalog = await this.getCatalog();
        const newCatalog = update(currentCatalog);
        await this.setCatalog(newCatalog);
    }
    async save(data, metadata) {
        return (await this.saveMany([{ data, metadata }]))[0].id;
    }
    async saveMany(items) {
        if (!this.db) {
            throw new Error("Database not initialized");
        }
        const transaction = this.db.transaction(filesStoreName, "readwrite");
        const store = transaction.objectStore(filesStoreName);
        const results = [];
        for await (const item of items) {
            const request = store.add(item.data);
            const result = await requestToPromise(request);
            results.push({
                id: result,
                metadata: item.metadata,
            });
        }
        await this.updateCatalog((catalog) => {
            for (const { id, metadata } of results) {
                catalog.files[id] = metadata;
            }
            return catalog;
        });
        return results;
    }
    async load(id) {
        if (!this.db) {
            throw new Error("Database not initialized");
        }
        const transaction = this.db.transaction(filesStoreName, "readonly");
        const store = transaction.objectStore(filesStoreName);
        const request = store.get(id);
        const result = await requestToPromise(request);
        return result ?? null;
    }
    async delete(id) {
        await this.deleteMany([id]);
    }
    async deleteMany(ids) {
        if (!this.db) {
            throw new Error("Database not initialized");
        }
        const transaction = this.db.transaction(filesStoreName, "readwrite");
        const store = transaction.objectStore(filesStoreName);
        for (const id of ids) {
            store.delete(id);
        }
        await this.updateCatalog((catalog) => {
            for (const id of ids) {
                delete catalog.files[id];
            }
            return catalog;
        });
    }
    async list() {
        const catalog = await this.getCatalog();
        return catalog.files;
    }
}
function requestToPromise(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}
//# sourceMappingURL=IndexedDBStorage.js.map