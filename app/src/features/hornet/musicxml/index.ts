import { extractNativeProject, type NativeProjectInput } from "./nativeProject"
import { buildNotationScore, type NotationBuildOptions } from "./notation"
import { writeMusicXml } from "./writer"
import type {
  MusicXmlExportResult,
  MusicXmlExportStats,
  NativeProjectObservation,
  NotationScore,
} from "./types"

const sanitizeFileName = (name: string) =>
  (name || "未命名工程").replace(/[\\/:*?"<>|]+/g, "_")

const countStats = (
  observation: NativeProjectObservation,
  score: NotationScore,
): MusicXmlExportStats => {
  let notes = 0
  let staccato = 0
  for (const track of observation.tracks) {
    notes += track.notes.length
    staccato += track.notes.filter((note) => note.staccato).length
  }
  let chords = 0
  let rests = 0
  let ties = 0
  for (const part of score.parts) {
    for (const measure of part.measures) {
      for (const piece of measure.pieces) {
        if (piece.isRest) rests += 1
        if (piece.chord.length > 1) chords += 1
        ties += piece.chord.filter((note) => note.tieFrom).length
      }
    }
  }
  return {
    parts: score.parts.length,
    measures: score.parts[0]?.measures.length ?? 0,
    notes,
    chords,
    rests,
    ties,
    staccato,
    pedalDirections: score.parts.reduce(
      (count, part) => count + part.pedalDirections.length,
      0,
    ),
    tempoMarkings: score.tempoMarkings.length,
  }
}

/**
 * Export the current native project state as MusicXML.
 *
 * Only native observations are read. The .dhf file, Song events and MIDI clip
 * containers are never mutated, and no intermediate MIDI file is generated.
 */
export const exportHornetMusicXml = (
  project: NativeProjectInput,
  options?: NotationBuildOptions,
): MusicXmlExportResult => {
  const observation = extractNativeProject(project)
  const built = buildNotationScore(observation, options)
  if (!built.ok) {
    return {
      ok: false,
      issues: built.issues,
      issueCount: built.issueCount,
      warnings: built.warnings,
    }
  }
  return {
    ok: true,
    fileName: `${sanitizeFileName(observation.name)}.musicxml`,
    xml: writeMusicXml(built.score),
    stats: countStats(observation, built.score),
    warnings: built.warnings,
  }
}
