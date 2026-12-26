import http from "http"
import { Readable } from "stream"
import type { HostStatus } from "./HostStatus"
import type { HostBridgeConnection } from "./hostCore"

export type HostBridgeSource = {
  getBridgeConnection: () => HostBridgeConnection | null
  getStatus: () => HostStatus
}

const ALLOWED_ROUTES: Readonly<Record<string, readonly string[]>> = {
  "/health": ["GET"],
  "/projects": ["GET"],
  "/file": ["GET"],
  "/inbox": ["GET"],
  "/inbox/file": ["GET"],
  "/inbox/open": ["POST"],
  "/dhf/list": ["GET"],
  "/dhf/file": ["GET"],
  "/dhf/save": ["POST"],
  "/save": ["POST"],
  "/delete": ["POST"],
  "/project/rename": ["POST"],
  "/project/delete": ["POST"],
}

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
])

const jsonResponse = (
  body: Record<string, unknown>,
  status: number,
  extraHeaders?: Record<string, string>,
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  })

const notFoundResponse = (): Response =>
  jsonResponse(
    {
      error: "not_found",
      message: "Host route is not available through this bridge.",
    },
    404,
  )

const methodNotAllowedResponse = (allowed: readonly string[]): Response =>
  jsonResponse(
    {
      error: "method_not_allowed",
      message: "This Host route does not allow that method.",
    },
    405,
    { Allow: allowed.join(", ") },
  )

const hostUnavailableResponse = (source: HostBridgeSource): Response => {
  const status = source.getStatus()
  const detail = [status.message, status.detail].filter(Boolean).join("：")
  return jsonResponse(
    {
      error: "host_unavailable",
      message: detail ? `Host Core 不可用：${detail}` : "Host Core 暂不可用。",
    },
    503,
  )
}

const convertIncomingHeaders = (
  request: Request,
  connection: HostBridgeConnection,
): http.OutgoingHttpHeaders => {
  const headers: http.OutgoingHttpHeaders = {
    Authorization: `Bearer ${connection.token}`,
  }
  const contentType = request.headers.get("content-type")
  if (contentType) {
    headers["Content-Type"] = contentType
  }
  const contentLength = request.headers.get("content-length")
  if (contentLength) {
    headers["Content-Length"] = contentLength
  }
  const accept = request.headers.get("accept")
  if (accept) {
    headers.Accept = accept
  }
  return headers
}

const forwardRequest = (
  request: Request,
  connection: HostBridgeConnection,
  hostPath: string,
): Promise<Response> =>
  new Promise((resolve, reject) => {
    let settled = false
    const finish = (response: Response) => {
      if (settled) {
        return
      }
      settled = true
      resolve(response)
    }
    const fail = (error: Error) => {
      if (settled) {
        return
      }
      settled = true
      reject(error)
    }

    const headers = convertIncomingHeaders(request, connection)
    const proxyRequest = http.request(
      {
        host: "127.0.0.1",
        port: connection.port,
        path: hostPath,
        method: request.method,
        headers,
      },
      (proxyResponse) => {
        const headers = new Headers()
        for (const [name, value] of Object.entries(proxyResponse.headers)) {
          if (!value || HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
            continue
          }
          if (Array.isArray(value)) {
            for (const item of value) {
              headers.append(name, item)
            }
          } else {
            headers.set(name, value)
          }
        }
        const status = proxyResponse.statusCode ?? 502
        if (status === 204 || status === 304) {
          proxyResponse.resume()
          finish(
            new Response(null, {
              status,
              statusText: proxyResponse.statusMessage,
              headers,
            }),
          )
          return
        }
        const body = Readable.toWeb(
          proxyResponse,
        ) as unknown as ReadableStream<Uint8Array>
        finish(
          new Response(body, {
            status,
            statusText: proxyResponse.statusMessage,
            headers,
          }),
        )
      },
    )
    proxyRequest.on("error", (error) => fail(error))
    request.signal.addEventListener(
      "abort",
      () => {
        proxyRequest.destroy()
      },
      { once: true },
    )

    const sendBody = async () => {
      if (!request.body) {
        proxyRequest.end()
        return
      }
      const contentLength = request.headers.get("content-length")
      if (contentLength) {
        const stream = Readable.fromWeb(
          request.body as Parameters<typeof Readable.fromWeb>[0],
        )
        stream.on("error", (error) => proxyRequest.destroy(error))
        stream.pipe(proxyRequest)
        return
      }
      const body = Buffer.from(await request.arrayBuffer())
      proxyRequest.setHeader("Content-Length", String(body.length))
      proxyRequest.end(body)
    }
    void sendBody().catch((error: unknown) => {
      proxyRequest.destroy(
        error instanceof Error ? error : new Error(String(error)),
      )
    })
  })

export const createHostBridge = (
  source: HostBridgeSource,
): ((request: Request) => Promise<Response>) => {
  return async (request: Request): Promise<Response> => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return new Response("Bad Request", { status: 400 })
    }
    if (url.protocol !== "hornet:" || url.host !== "app") {
      return new Response("Not Found", { status: 404 })
    }
    if (!url.pathname.startsWith("/host/")) {
      return notFoundResponse()
    }

    const hostPath = url.pathname.slice("/host".length)
    const allowedMethods = ALLOWED_ROUTES[hostPath]
    if (!allowedMethods) {
      return notFoundResponse()
    }
    if (!allowedMethods.includes(request.method)) {
      return methodNotAllowedResponse(allowedMethods)
    }

    const connection = source.getBridgeConnection()
    if (!connection) {
      return hostUnavailableResponse(source)
    }

    try {
      return await forwardRequest(
        request,
        connection,
        `${hostPath}${url.search}`,
      )
    } catch {
      return jsonResponse(
        {
          error: "host_connection_failed",
          message: "Host Core 连接失败。",
        },
        502,
      )
    }
  }
}
