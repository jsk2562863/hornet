import {
  rationalCompare,
  type Rational,
} from "../timing"
import type {
  Beam,
  NotationScore,
  Pitch,
  RhythmicValue,
  ScorePart,
  ScorePartGroup,
  ScorePedalDirection,
  ScoreTempoMarking,
} from "./types"

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")

const formatNumber = (value: number): string =>
  String(Math.round(value * 100) / 100)

const pitchXml = (pitch: Pitch): string =>
  [
    "<pitch>",
    `  <step>${pitch.step}</step>`,
    ...(pitch.alter !== 0 ? [`  <alter>${pitch.alter}</alter>`] : []),
    `  <octave>${pitch.octave}</octave>`,
    "</pitch>",
  ].join("\n")

const accidentalName = (alter: number, current: number): string | null => {
  if (alter === current) return null
  switch (alter) {
    case 0:
      return "natural"
    case 1:
      return "sharp"
    case -1:
      return "flat"
    case 2:
      return "double-sharp"
    case -2:
      return "flat-flat"
    default:
      return null
  }
}

const groupPartIndexes = (
  groups: readonly ScorePartGroup[],
  parts: readonly ScorePart[],
): { starts: Map<number, ScorePartGroup>; ends: Map<number, ScorePartGroup> } => {
  const indexByPartId = new Map(parts.map((part, index) => [part.id, index]))
  const starts = new Map<number, ScorePartGroup>()
  const ends = new Map<number, ScorePartGroup>()
  for (const group of groups) {
    const indexes = group.partIds
      .map((id) => indexByPartId.get(id))
      .filter((index): index is number => index !== undefined)
      .sort((first, second) => first - second)
    if (indexes.length < 2) continue
    const contiguous = indexes.every(
      (value, index) => index === 0 || value === indexes[index - 1] + 1,
    )
    if (!contiguous) continue
    if (
      indexes.some(
        (index) => starts.has(index) || ends.has(index),
      )
    ) {
      continue
    }
    starts.set(indexes[0], group)
    ends.set(indexes[indexes.length - 1], group)
  }
  return { starts, ends }
}

type NoteEmission = {
  depth: number
  isRest: boolean
  measureRest: boolean
  chord: boolean
  pitch?: Pitch
  duration: Rational
  value: RhythmicValue | null
  tieFrom: boolean
  tieTo: boolean
  articulationStaccato: boolean
  accidental: string | null
  beams: Beam[]
}

/** Write a standard score-partwise MusicXML document. */
export const writeMusicXml = (score: NotationScore): string => {
  const lines: string[] = []
  const push = (depth: number, text: string) => {
    lines.push(`${"  ".repeat(depth)}${text}`)
  }
  const { divisions } = score

  const durationToDivisions = (duration: Rational): number => {
    const value = (duration.numerator * divisions) / duration.denominator
    if (!Number.isInteger(value)) {
      throw new Error(
        `duration ${duration.numerator}/${duration.denominator} is not representable with divisions ${divisions}`,
      )
    }
    return value
  }
  const offsetToDivisions = (offset: Rational): number =>
    Math.round((offset.numerator * divisions) / offset.denominator)

  const emitNote = (note: NoteEmission) => {
    const { depth } = note
    push(depth, "<note>")
    if (note.chord) push(depth + 1, "<chord/>")
    if (note.isRest) {
      push(
        depth + 1,
        note.measureRest ? '<rest measure="yes"/>' : "<rest/>",
      )
    } else if (note.pitch) {
      for (const line of pitchXml(note.pitch).split("\n")) {
        push(depth + 1, line)
      }
    }
    push(depth + 1, `<duration>${durationToDivisions(note.duration)}</duration>`)
    if (!note.isRest) {
      if (note.tieFrom) push(depth + 1, '<tie type="stop"/>')
      if (note.tieTo) push(depth + 1, '<tie type="start"/>')
    }
    push(depth + 1, "<voice>1</voice>")
    if (note.value !== null) {
      push(depth + 1, `<type>${note.value.type}</type>`)
      for (let i = 0; i < note.value.dots; i += 1) {
        push(depth + 1, "<dot/>")
      }
      if (!note.isRest && note.accidental !== null) {
        push(depth + 1, `<accidental>${note.accidental}</accidental>`)
      }
      if (note.value.timeModification) {
        push(depth + 1, "<time-modification>")
        push(
          depth + 2,
          `<actual-notes>${note.value.timeModification.actualNotes}</actual-notes>`,
        )
        push(
          depth + 2,
          `<normal-notes>${note.value.timeModification.normalNotes}</normal-notes>`,
        )
        push(depth + 1, "</time-modification>")
      }
    }
    if (!note.isRest) {
      for (const beam of note.beams) {
        push(depth + 1, `<beam number="${beam.number}">${beam.type}</beam>`)
      }
      if (note.tieFrom || note.tieTo || note.articulationStaccato) {
        push(depth + 1, "<notations>")
        if (note.tieFrom) push(depth + 2, '<tied type="stop"/>')
        if (note.tieTo) push(depth + 2, '<tied type="start"/>')
        if (note.articulationStaccato) {
          push(depth + 2, "<articulations>")
          push(depth + 3, "<staccato/>")
          push(depth + 2, "</articulations>")
        }
        push(depth + 1, "</notations>")
      }
    }
    push(depth, "</note>")
  }

  const emitTempo = (marking: ScoreTempoMarking) => {
    push(3, '<direction placement="above">')
    push(4, "<direction-type>")
    push(5, "<metronome>")
    push(6, "<beat-unit>quarter</beat-unit>")
    push(6, `<per-minute>${formatNumber(marking.perMinute)}</per-minute>`)
    push(5, "</metronome>")
    push(4, "</direction-type>")
    const offset = offsetToDivisions(marking.offset)
    if (offset !== 0) push(4, `<offset>${offset}</offset>`)
    push(4, `<sound tempo="${formatNumber(marking.perMinute)}"/>`)
    push(3, "</direction>")
  }

  const emitPedal = (direction: ScorePedalDirection) => {
    push(3, '<direction placement="below">')
    push(
      4,
      `<direction-type><pedal type="${direction.type}" line="yes"/></direction-type>`,
    )
    const offset = offsetToDivisions(direction.offset)
    if (offset !== 0) push(4, `<offset>${offset}</offset>`)
    push(4, "<voice>1</voice>")
    push(3, "</direction>")
  }

  const { starts: groupStarts, ends: groupEnds } = groupPartIndexes(
    score.partGroups,
    score.parts,
  )

  lines.push('<?xml version="1.0" encoding="UTF-8"?>')
  lines.push(
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
  )
  push(0, '<score-partwise version="3.1">')
  push(1, "<work>")
  push(2, `<work-title>${escapeXml(score.title)}</work-title>`)
  push(1, "</work>")
  push(1, "<identification>")
  push(2, "<encoding>")
  push(3, "<software>Hornet MusicXML Export</software>")
  push(2, "</encoding>")
  push(1, "</identification>")
  push(1, "<part-list>")
  score.parts.forEach((part, index) => {
    const startGroup = groupStarts.get(index)
    if (startGroup) {
      push(2, `<part-group type="start" number="${startGroup.number}">`)
      push(3, "<group-symbol>bracket</group-symbol>")
      push(3, "<group-barline>yes</group-barline>")
      push(2, "</part-group>")
    }
    push(2, `<score-part id="${part.id}">`)
    push(3, `<part-name>${escapeXml(part.name)}</part-name>`)
    push(2, "</score-part>")
    const endGroup = groupEnds.get(index)
    if (endGroup) {
      push(2, `<part-group type="stop" number="${endGroup.number}"/>`)
    }
  })
  push(1, "</part-list>")

  score.parts.forEach((part, partIndex) => {
    push(1, `<part id="${part.id}">`)
    part.measures.forEach((measure, measureIndex) => {
      push(2, `<measure number="${measureIndex + 1}">`)
      if (measureIndex === 0 || measure.timeSignature) {
        push(3, "<attributes>")
        if (measureIndex === 0) {
          push(4, `<divisions>${divisions}</divisions>`)
          push(4, "<key><fifths>0</fifths></key>")
        }
        if (measure.timeSignature) {
          push(4, "<time>")
          push(5, `<beats>${measure.timeSignature.numerator}</beats>`)
          push(5, `<beat-type>${measure.timeSignature.denominator}</beat-type>`)
          push(4, "</time>")
        }
        if (measureIndex === 0) {
          const sign = part.clef === "treble" ? "G" : "F"
          const line = part.clef === "treble" ? 2 : 4
          push(4, `<clef><sign>${sign}</sign><line>${line}</line></clef>`)
        }
        push(3, "</attributes>")
      }

      const directionEntries: {
        offset: Rational
        order: number
        emit: () => void
      }[] = []
      if (partIndex === 0) {
        for (const marking of score.tempoMarkings) {
          if (marking.measure === measureIndex) {
            directionEntries.push({
              offset: marking.offset,
              order: 0,
              emit: () => emitTempo(marking),
            })
          }
        }
      }
      for (const direction of part.pedalDirections) {
        if (direction.measure === measureIndex) {
          directionEntries.push({
            offset: direction.offset,
            order: direction.type === "stop" ? 0 : 1,
            emit: () => emitPedal(direction),
          })
        }
      }
      directionEntries.sort((first, second) => {
        const offsetDiff = rationalCompare(first.offset, second.offset)
        return offsetDiff !== 0 ? offsetDiff : first.order - second.order
      })
      for (const entry of directionEntries) entry.emit()

      const accidentalState = new Map<string, number>()
      const takeAccidental = (pitch: Pitch, tieFrom: boolean) => {
        const key = `${pitch.step}${pitch.octave}`
        const current = accidentalState.get(key) ?? 0
        const accidental = tieFrom
          ? null
          : accidentalName(pitch.alter, current)
        accidentalState.set(key, pitch.alter)
        return accidental
      }

      for (const piece of measure.pieces) {
        if (piece.isRest) {
          emitNote({
            depth: 3,
            isRest: true,
            measureRest: piece.measureRest,
            chord: false,
            duration: piece.measureRest
              ? piece.duration
              : piece.value?.duration ?? piece.duration,
            value: piece.value,
            tieFrom: false,
            tieTo: false,
            articulationStaccato: false,
            accidental: null,
            beams: [],
          })
          continue
        }
        if (piece.value === null) {
          throw new Error("non-rest MusicXML piece has no rhythmic value")
        }
        piece.chord.forEach((chordNote, chordIndex) => {
          emitNote({
            depth: 3,
            isRest: false,
            measureRest: false,
            chord: chordIndex > 0,
            pitch: chordNote.pitch,
            duration: piece.value?.duration ?? piece.duration,
            value: piece.value,
            tieFrom: chordNote.tieFrom,
            tieTo: chordNote.tieTo,
            articulationStaccato: chordNote.articulationStaccato,
            accidental: takeAccidental(chordNote.pitch, chordNote.tieFrom),
            beams: chordIndex === 0 ? piece.beams : [],
          })
        })
      }

      if (measureIndex === part.measures.length - 1) {
        push(3, '<barline location="right">')
        push(4, "<bar-style>light-heavy</bar-style>")
        push(3, "</barline>")
      }
      push(2, "</measure>")
    })
    push(1, "</part>")
  })

  push(0, "</score-partwise>")
  return `${lines.join("\n")}\n`
}
