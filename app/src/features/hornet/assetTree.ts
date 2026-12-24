// Hornet 素材树模型：每个项目一棵。素材里没有文件夹节点；文件本身可以包含子文件（子类）。
// 素材里不显示文件夹节点，但文件的“子类”(children) 会保留，用来记录工程项目的分级关系。
// 不做磁盘目录镜像；整棵树跟着 .dhf 走。

export type AssetKind = "audio" | "midi"

export type AssetFile = {
  type: "file"
  id: string
  name: string
  kind: AssetKind
  /** 音频或 MIDI 的二进制 */
  blob: Blob
  /** 子类 / 子文件 */
  children?: AssetNode[]
}

export type AssetFolder = {
  type: "folder"
  id: string
  name: string
  children: AssetNode[]
}

export type AssetNode = AssetFolder | AssetFile

export const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const SUPPORTED_ASSET_RE = /\.(mid|midi|wav|mp3|flac|ogg|m4a|aac|aif|aiff)$/i

export const isSupportedAssetName = (name: string) => SUPPORTED_ASSET_RE.test(name)

export const createFile = (name: string, kind: AssetKind, blob: Blob): AssetFile => ({
  type: "file",
  id: newId(),
  name,
  kind,
  blob,
})

/** 旧数据兼容用；界面不再新建文件夹 */
export const createFolder = (name: string): AssetFolder => ({
  type: "folder",
  id: newId(),
  name,
  children: [],
})

export const childrenOf = (n: AssetNode): AssetNode[] => (n.type === "folder" ? n.children : n.children ?? [])

/** 把旧文件夹节点拍平；文件自己的 children（子类）保留 */
export const normalizeAssets = (nodes: AssetNode[]): AssetNode[] => {
  const out: AssetNode[] = []
  for (const n of nodes) {
    if (n.type === "folder") {
      out.push(...normalizeAssets(n.children))
    } else {
      const kids = n.children ? normalizeAssets(n.children) : null
      out.push(kids ? { ...n, children: kids } : { ...n })
    }
  }
  return out
}

export const findNode = (nodes: AssetNode[], id: string): AssetNode | null => {
  for (const n of nodes) {
    if (n.id === id) return n
    const found = findNode(childrenOf(n), id)
    if (found) return found
  }
  return null
}

export const flattenFiles = (nodes: AssetNode[]): AssetFile[] => {
  const out: AssetFile[] = []
  for (const n of nodes) {
    if (n.type === "file") out.push(n)
    out.push(...flattenFiles(childrenOf(n)))
  }
  return out
}

const insertAt = (nodes: AssetNode[], parentId: string | null, node: AssetNode): AssetNode[] => {
  if (parentId === null) return [...nodes, node]
  return nodes.map((n) => {
    if (n.id === parentId) return { ...n, children: [...childrenOf(n), node] }
    if (n.type === "folder") return { ...n, children: insertAt(n.children, parentId, node) }
    if (n.children) return { ...n, children: insertAt(n.children, parentId, node) }
    return n
  })
}

/** 往指定节点（null = 根）里加入节点，自动避开重名 */
export const addNode = (nodes: AssetNode[], parentId: string | null, node: AssetNode): AssetNode[] => {
  const parent = parentId ? findNode(nodes, parentId) : null
  const siblings = parent ? childrenOf(parent) : nodes
  let name = node.name
  let counter = 1
  while (siblings.some((s) => s.name === name)) {
    const dot = node.name.lastIndexOf(".")
    name =
      dot > 0
        ? `${node.name.slice(0, dot)} (${counter})${node.name.slice(dot)}`
        : `${node.name} (${counter})`
    counter += 1
  }
  return insertAt(nodes, parentId, { ...node, name })
}

export const removeNode = (nodes: AssetNode[], id: string): AssetNode[] => {
  const out: AssetNode[] = []
  for (const n of nodes) {
    if (n.id === id) continue
    if (n.type === "folder") out.push({ ...n, children: removeNode(n.children, id) })
    else if (n.children) out.push({ ...n, children: removeNode(n.children, id) })
    else out.push(n)
  }
  return out
}

export const renameNode = (nodes: AssetNode[], id: string, name: string): AssetNode[] =>
  nodes.map((n) => {
    if (n.id === id) return { ...n, name }
    const kids = childrenOf(n)
    if (kids.length > 0) return { ...n, children: renameNode(kids, id, name) }
    return n
  })

export const cloneAssets = (nodes: AssetNode[]): AssetNode[] =>
  nodes.map((n) =>
    n.type === "folder" ? { ...n, children: cloneAssets(n.children) } : { ...n, children: cloneAssets(childrenOf(n)) },
  )

type ListInfo = {
  list: AssetNode[]
  parentNode: AssetNode | null
  parentList: AssetNode[] | null
}

const locateList = (nodes: AssetNode[], id: string): ListInfo | null => {
  if (nodes.some((n) => n.id === id)) return { list: nodes, parentNode: null, parentList: null }
  for (const n of nodes) {
    const kids = childrenOf(n)
    if (kids.some((k) => k.id === id)) return { list: kids, parentNode: n, parentList: nodes }
    const found = locateList(kids, id)
    if (found) return found
  }
  return null
}

const sameList = (nodes: AssetNode[], ids: string[]): ListInfo | null => {
  if (ids.length === 0) return null
  const info = locateList(nodes, ids[0])
  if (!info) return null
  if (!ids.every((id) => info.list.some((n) => n.id === id))) return null
  return info
}

/** 同级上移/下移（dir: -1 上，1 下）。选中的项必须位于同一层级 */
export const moveAssetSiblings = (nodes: AssetNode[], ids: string[], dir: -1 | 1): AssetNode[] => {
  const tree = cloneAssets(nodes)
  const info = sameList(tree, ids)
  if (!info) return nodes
  const sel = new Set(ids)
  const list = info.list
  const indices = list.map((n, i) => (sel.has(n.id) ? i : -1)).filter((i) => i >= 0)
  if (dir < 0) {
    for (const i of indices) {
      if (i > 0 && !sel.has(list[i - 1].id)) {
        ;[list[i - 1], list[i]] = [list[i], list[i - 1]]
      }
    }
  } else {
    for (const i of [...indices].reverse()) {
      if (i < list.length - 1 && !sel.has(list[i + 1].id)) {
        ;[list[i], list[i + 1]] = [list[i + 1], list[i]]
      }
    }
  }
  return tree
}

/** Shift+↑：选中项变成上一个同级文件的子类 */
export const indentAssets = (nodes: AssetNode[], ids: string[]): AssetNode[] => {
  const tree = cloneAssets(nodes)
  const info = sameList(tree, ids)
  if (!info) return nodes
  const sel = new Set(ids)
  const list = info.list
  const first = list.findIndex((n) => sel.has(n.id))
  if (first <= 0) return nodes
  const prev = list[first - 1]
  if (sel.has(prev.id)) return nodes
  const moving = list.filter((n) => sel.has(n.id))
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (sel.has(list[i].id)) list.splice(i, 1)
  }
  if (prev.type === "folder") prev.children = [...prev.children, ...moving]
  else prev.children = [...(prev.children ?? []), ...moving]
  return tree
}

/** Shift+↓：选中项移出当前子类，放到父文件之后（同级） */
export const outdentAssets = (nodes: AssetNode[], ids: string[]): AssetNode[] => {
  const tree = cloneAssets(nodes)
  const info = sameList(tree, ids)
  if (!info || !info.parentNode || !info.parentList) return nodes
  const parent = info.parentNode
  const parentList = info.parentList
  const parentIndex = parentList.findIndex((n) => n.id === parent.id)
  if (parentIndex < 0) return nodes
  const sel = new Set(ids)
  const moving = info.list.filter((n) => sel.has(n.id))
  for (let i = info.list.length - 1; i >= 0; i -= 1) {
    if (sel.has(info.list[i].id)) info.list.splice(i, 1)
  }
  parentList.splice(parentIndex + 1, 0, ...moving)
  return tree
}

export type AssetFileEntry = { file: File; path: string }

/** 从任意来源的文件条目构建素材列表；path 只用来取文件名，素材树本身不保留目录结构 */
export async function nodesFromFileEntries(entries: AssetFileEntry[]): Promise<AssetNode[]> {
  const out: AssetNode[] = []
  const used = new Set<string>()
  for (const { file: f, path } of entries) {
    const rel = path || f.name
    const parts = rel.split("/").filter(Boolean)
    const fileName = parts.pop() ?? f.name
    // 只收音频/MIDI，文件夹里的其它文件直接忽略
    if (!isSupportedAssetName(fileName)) continue
    const kind: AssetKind = /\.(mid|midi)$/i.test(fileName) ? "midi" : "audio"
    // 立即把 File 读成内存 Blob，避免后续 File 引用失效（NotReadableError）
    const bytes = await f.arrayBuffer()
    const blob = new Blob([bytes], { type: f.type || (kind === "midi" ? "audio/midi" : "audio/mpeg") })
    let name = fileName
    let n = 2
    while (used.has(name)) {
      const dot = fileName.lastIndexOf(".")
      name = dot > 0 ? `${fileName.slice(0, dot)} (${n})${fileName.slice(dot)}` : `${fileName} (${n})`
      n += 1
    }
    used.add(name)
    out.push(createFile(name, kind, blob))
  }
  return out
}

/** 从文件夹选择器的 File[] 构建素材列表：素材里只有文件，没有文件夹 */
export async function nodesFromFileList(files: File[]): Promise<AssetNode[]> {
  return nodesFromFileEntries(
    files.map((f) => ({ file: f, path: (f as any).webkitRelativePath || f.name })),
  )
}
