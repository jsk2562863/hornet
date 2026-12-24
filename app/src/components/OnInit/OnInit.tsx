import { useProgress } from "dialog-hooks"
import { type FC, useEffect, useRef, useState } from "react"
import { useSetSong } from "../../actions"
import { songFromArrayBuffer } from "../../actions/file"
import { useLoadSongFromExternalMidiFile } from "../../features/cloud-file/hooks/cloudSong"
import { useSoundFont } from "../../features/soundfont/hooks/useSoundFont"
import { isRunningInElectron } from "../../helpers/platform"
import { useStores } from "../../hooks/useStores"
import { useLocalization } from "../../localize/useLocalization"
import { InitializeErrorDialog } from "./InitializeErrorDialog"

export const OnInit: FC = () => {
  const rootStore = useStores()
  const setSong = useSetSong()
  const loadSongFromExternalMidiFile = useLoadSongFromExternalMidiFile()

  const [isErrorDialogOpen, setIsErrorDialogOpen] = useState(false)
  const [errorMessage, setErrorMessage] = useState("")
  const { show: showProgress } = useProgress()
  const localized = useLocalization()
  const { initSoundFont } = useSoundFont()
  const didInit = useRef(false)

  const init = async () => {
    const closeProgress = showProgress(localized["initializing"])
    try {
      await rootStore.init()
      // 音色在后台加载：它要解码 50MB 的 SoundFont，且依赖 AudioContext，
      // 未获得用户手势时可能一直挂起，不能阻塞首屏。
      initSoundFont().catch((err: unknown) => {
        console.warn("soundfont load failed:", err)
      })
      // Web MIDI 需要浏览器权限弹窗，未授权时 Promise 会一直挂起，
      // 本地开发阶段先跳过，避免卡在 “Initializing…”。
      // await initMIDIDevice()
    } catch (e) {
      setIsErrorDialogOpen(true)
      setErrorMessage((e as Error).message)
    } finally {
      closeProgress()
    }
  }

  const loadExternalMidiIfNeeded = async () => {
    const params = new URLSearchParams(window.location.search)
    const openParam = params.get("open")

    if (openParam) {
      const closeProgress = showProgress(localized["loading-external-midi"])
      try {
        const song = await loadSongFromExternalMidiFile(openParam)
        setSong(song)
      } catch (e) {
        setIsErrorDialogOpen(true)
        setErrorMessage((e as Error).message)
      } finally {
        closeProgress()
      }
    }
  }

  const loadArgumentFileIfNeeded = async () => {
    if (!isRunningInElectron()) {
      return
    }
    const closeProgress = showProgress(localized["loading-file"])
    try {
      const filePath = await window.electronAPI.getArgument()
      if (filePath) {
        const data = await window.electronAPI.readFile(filePath)
        const song = songFromArrayBuffer(data, filePath)
        setSong(song)
      }
    } catch (e) {
      setIsErrorDialogOpen(true)
      setErrorMessage((e as Error).message)
    } finally {
      closeProgress()
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: ignore
  useEffect(() => {
    // StrictMode runs effects twice in development
    if (didInit.current) {
      return
    }
    didInit.current = true
    ;(async () => {
      await init()
      await loadExternalMidiIfNeeded()
      await loadArgumentFileIfNeeded()
    })()
  }, [])

  return (
    <InitializeErrorDialog
      open={isErrorDialogOpen}
      message={errorMessage}
      onClose={() => setIsErrorDialogOpen(false)}
    />
  )
}
