// Hornet 工程持久化（浏览器端 IndexedDB）
// 说明：真正的磁盘格式（.dhf）在 Tool Host 接入后由宿主读写；
// 这一层先保证刷新/崩溃后不丢工程（轨道内容以 MIDI 字节保存）。
const DB_NAME = "hornet"
const STORE = "projects"
const KEY = "workspace-v1"

export type SavedTab = {
  id: string
  name: string
  midi: ArrayBuffer | null
  audio: Blob | null
  audioName: string
  audioOffset: number
  groups: string[][] | null
  assets?: any[]
  audioZones?: any[]
}

export type SavedWorkspace = {
  tabs: SavedTab[]
  activeId: string | null
  savedAt: number
}

const openDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

export async function saveWorkspace(data: SavedWorkspace): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite")
    tx.objectStore(STORE).put(data, KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

export async function loadWorkspace(): Promise<SavedWorkspace | null> {
  const db = await openDb()
  const out = await new Promise<SavedWorkspace | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly")
    const req = tx.objectStore(STORE).get(KEY)
    req.onsuccess = () => resolve((req.result as SavedWorkspace) ?? null)
    req.onerror = () => reject(req.error)
  })
  db.close()
  return out
}

export async function clearWorkspace(): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite")
    tx.objectStore(STORE).delete(KEY)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}
