import { createReadStream, promises as fs, type Stats } from "fs"
import path from "path"
import { Readable } from "stream"

export const APP_PROTOCOL = "hornet"
export const APP_HOST = "app"
export const APP_ENTRY_URL = `${APP_PROTOCOL}://${APP_HOST}/edit.html`

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".eot": "application/vnd.ms-fontobject",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".mid": "audio/midi",
  ".midi": "audio/midi",
  ".sf2": "application/octet-stream",
  ".sf3": "application/octet-stream",
  ".sfogg": "application/octet-stream",
  ".dls": "application/octet-stream",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".map": "application/json; charset=utf-8",
}

export type AppProtocolOptions = {
  rendererRoot: string
  hostBridge: (request: Request) => Promise<Response>
}

const notFound = (): Response =>
  new Response("Not Found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  })

const methodNotAllowed = (): Response =>
  new Response("Method Not Allowed", {
    status: 405,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      Allow: "GET, HEAD",
    },
  })

export const createAppProtocolHandler = ({
  rendererRoot,
  hostBridge,
}: AppProtocolOptions): ((request: Request) => Promise<Response>) => {
  const root = path.resolve(rendererRoot)

  return async (request: Request): Promise<Response> => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return new Response("Bad Request", { status: 400 })
    }
    if (url.protocol !== `${APP_PROTOCOL}:` || url.host !== APP_HOST) {
      return notFound()
    }
    if (url.pathname === "/host" || url.pathname.startsWith("/host/")) {
      return hostBridge(request)
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return methodNotAllowed()
    }

    let decodedPath: string
    try {
      decodedPath = decodeURIComponent(url.pathname)
    } catch {
      return new Response("Bad Request", { status: 400 })
    }
    const relativePath =
      decodedPath === "/" ? "edit.html" : decodedPath.replace(/^\/+/, "")
    const filePath = path.resolve(root, relativePath)
    const relativeToRoot = path.relative(root, filePath)
    if (
      relativeToRoot === ".." ||
      relativeToRoot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeToRoot)
    ) {
      return notFound()
    }

    let stats: Stats
    try {
      stats = await fs.stat(filePath)
    } catch {
      return notFound()
    }
    if (!stats.isFile()) {
      return notFound()
    }

    const contentType =
      CONTENT_TYPES[path.extname(filePath).toLowerCase()] ??
      "application/octet-stream"
    const headers = new Headers({
      "Content-Type": contentType,
      "Content-Length": String(stats.size),
    })
    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers })
    }
    const body = Readable.toWeb(
      createReadStream(filePath),
    ) as unknown as ReadableStream<Uint8Array>
    return new Response(body, { status: 200, headers })
  }
}
