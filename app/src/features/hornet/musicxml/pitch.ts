import type { Pitch } from "./types"

/**
 * First-version pitch spelling: no native key-signature data exists in .dhf,
 * so chromatic notes are written as sharps. Accidentals themselves are
 * emitted by the writer with per-measure state.
 */
const SHARP_SPELLING: readonly { step: Pitch["step"]; alter: number }[] = [
  { step: "C", alter: 0 },
  { step: "C", alter: 1 },
  { step: "D", alter: 0 },
  { step: "D", alter: 1 },
  { step: "E", alter: 0 },
  { step: "F", alter: 0 },
  { step: "F", alter: 1 },
  { step: "G", alter: 0 },
  { step: "G", alter: 1 },
  { step: "A", alter: 0 },
  { step: "A", alter: 1 },
  { step: "B", alter: 0 },
]

export const midiNoteToPitch = (noteNumber: number): Pitch => {
  const clamped = Math.max(0, Math.min(127, Math.round(noteNumber)))
  const spelling = SHARP_SPELLING[clamped % 12]
  return {
    step: spelling.step,
    alter: spelling.alter,
    octave: Math.floor(clamped / 12) - 1,
  }
}
