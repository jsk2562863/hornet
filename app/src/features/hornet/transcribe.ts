export type TranscribeModel = "small" | "medium"

export type TranscribeProgress = {
  done: number
  total: number
}

type SseEvent =
  | { type: "start"; pitch: number; start_time: number; index: number; instrument: string }
  | { type: "end"; end_time: number; start_event_index: number }
  | { type: "progress"; completed?: number; total?: number }
  | { type: "transcription_complete"; data: string; beat_grid?: unknown }
  | { type: string }

const base64ToArrayBuffer = (b64: string) => {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

/**
 * 调用本地 MuScriptor 服务转录音频，返回 MIDI 二进制。
 * 走 Vite 代理：/ms-small -> 8222, /ms-medium -> 8223
 */
export async function transcribeAudio(
  file: Blob,
  model: TranscribeModel,
  onProgress?: (p: TranscribeProgress) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const form = new FormData()
  form.append("file", file)

  const res = await fetch(`/ms-${model}/transcribe`, {
    method: "POST",
    body: form,
    signal: signal ?? null,
  })
  if (!res.ok || !res.body) {
    throw new Error(`转录服务返回 ${res.status}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let midi: ArrayBuffer | null = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let cut = buffer.indexOf("\n\n")
    while (cut !== -1) {
      const chunk = buffer.slice(0, cut)
      buffer = buffer.slice(cut + 2)
      cut = buffer.indexOf("\n\n")

      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data:")) continue
        const raw = line.slice(5).trim()
        if (!raw) continue
        let ev: SseEvent
        try {
          ev = JSON.parse(raw) as SseEvent
        } catch {
          continue
        }
        if (ev.type === "progress") {
          const p = ev as { completed?: number; total?: number }
          onProgress?.({ done: p.completed ?? 0, total: p.total ?? 0 })
        } else if (ev.type === "transcription_complete") {
          const c = ev as { data: string }
          midi = base64ToArrayBuffer(c.data)
        }
      }
    }
  }

  if (!midi) throw new Error("转录结束但没有收到 MIDI")
  return midi
}
