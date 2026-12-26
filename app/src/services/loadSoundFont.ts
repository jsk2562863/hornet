import {
  defaultSoundFontId,
  type SoundFontItem,
} from "@signal-app/core"
import { SoundFont } from "@signal-app/player"
import { soundFontRepository } from "./repositories"

export async function loadSoundFontItem(soundFont: SoundFontItem) {
  switch (soundFont.type) {
    case "local":
      return SoundFont.load(soundFont.data)
    case "remote":
      return await SoundFont.loadFromURL(soundFont.url)
    case "file": {
      const data = await window.electronAPI.readFile(soundFont.path)
      return await SoundFont.load(data)
    }
  }
}

export async function loadDefaultSoundFont() {
  const soundFont = await soundFontRepository.getItem(defaultSoundFontId)
  if (soundFont === null) {
    throw new Error("Default SoundFont not found")
  }
  return await loadSoundFontItem(soundFont)
}
