export declare class IndexedDBStorage<Data, Metadata> {
    private readonly dbName;
    private readonly version;
    private db;
    constructor(dbName: string, version: number);
    init(): Promise<void>;
    private openDatabase;
    private getCatalog;
    private setCatalog;
    private updateCatalog;
    save(data: Data, metadata: Metadata): Promise<number>;
    saveMany(items: {
        data: Data;
        metadata: Metadata;
    }[]): Promise<{
        id: number;
        metadata: Metadata;
    }[]>;
    load(id: number): Promise<Data | null>;
    delete(id: number): Promise<void>;
    deleteMany(ids: number[]): Promise<void>;
    list(): Promise<{
        [key: string]: Metadata;
    }>;
}
