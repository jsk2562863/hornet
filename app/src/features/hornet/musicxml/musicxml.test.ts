import { describe, expect, it } from "vitest"
import {
  createTimingFromLegacy,
  type ProjectTiming,
  type TempoPoint,
} from "../timing"
import { exportHornetMusicXml } from "./index"

const TIMEBASE = 480
const TEMPO: TempoPoint[] = [{ tick: 0, us: 500_000 }]

const makeTiming = (gridDiv: number, contentEndTick: number) =>
  createTimingFromLegacy({
    timebase: TIMEBASE,
    tempo: TEMPO,
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    contentEndTick,
    gridDiv,
    extraMeasures: 2,
  })

const makeTrack = (
  id: number,
  channel: number,
  name: string,
  events: any[],
) => ({
  id,
  channel,
  name,
  isConductorTrack: false,
  getEvents: () => events,
})

const programEvent = (value: number) => ({
  type: "channel",
  subtype: "programChange",
  tick: 0,
  value,
})

const pedalEvent = (tick: number, value: number) => ({
  type: "channel",
  subtype: "controller",
  tick,
  controllerType: 64,
  value,
})

const makeClip = (
  notes: {
    tick: number
    duration: number
    noteNumber: number
    staccato?: boolean
  }[],
) => [
  {
    id: "clip-1",
    startTick: 0,
    lengthTick: 3840,
    notes,
  },
]

describe("native MusicXML export", () => {
  it("exports native clips, staccato, pedal, ties and part groups", () => {
    const timing = makeTiming(16, 3840)
    const rightHand = makeTrack(1, 0, "右手", [
      programEvent(0),
      pedalEvent(0, 127),
      pedalEvent(1920, 0),
      pedalEvent(1920, 127),
      pedalEvent(3840, 0),
    ])
    const leftHand = makeTrack(2, 1, "左手", [programEvent(32)])
    const input = {
      name: "MusicXML 测试",
      song: {
        timebase: TIMEBASE,
        endOfSong: 3840,
        tracks: [rightHand, leftHand],
      },
      midiClips: {
        "1": makeClip([
          { tick: 0, duration: 960, noteNumber: 55 },
          { tick: 0, duration: 480, noteNumber: 60 },
          { tick: 0, duration: 480, noteNumber: 64 },
          { tick: 480, duration: 60, noteNumber: 67, staccato: true },
          { tick: 1440, duration: 960, noteNumber: 72 },
          { tick: 2880, duration: 960, noteNumber: 76 },
        ]),
        "2": makeClip([
          { tick: 0, duration: 1920, noteNumber: 36 },
          { tick: 0, duration: 960, noteNumber: 43 },
          { tick: 1920, duration: 960, noteNumber: 40 },
        ]),
      },
      timing,
      groups: [["1", "2"]],
    }

    const result = exportHornetMusicXml(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.fileName).toBe("MusicXML 测试.musicxml")
    expect(result.stats).toMatchObject({
      parts: 2,
      measures: 2,
      notes: 9,
      staccato: 1,
      pedalDirections: 4,
      tempoMarkings: 1,
    })
    expect(result.xml).toContain('<score-partwise version="3.1">')
    expect(result.xml).toContain("<part-name>右手</part-name>")
    expect(result.xml).toContain("<part-name>左手</part-name>")
    expect(result.xml).toContain('<part-group type="start" number="1">')
    expect(result.xml).toContain('<part-group type="stop" number="1"/>')
    expect(result.xml).toContain("<clef><sign>G</sign><line>2</line></clef>")
    expect(result.xml).toContain("<clef><sign>F</sign><line>4</line></clef>")
    expect(result.xml).toContain("<key><fifths>0</fifths></key>")
    expect(result.xml).toContain("<beats>4</beats>")
    expect(result.xml).toContain("<beat-type>4</beat-type>")
    expect(result.xml).toContain("<chord/>")
    expect(result.xml).toContain("<staccato/>")
    expect(result.xml).toContain('<tie type="start"/>')
    expect(result.xml).toContain('<tie type="stop"/>')
    expect(result.xml).toContain('<tied type="start"/>')
    expect(result.xml).toContain('<pedal type="start" line="yes"/>')
    expect(result.xml).toContain('<pedal type="stop" line="yes"/>')
    expect(result.xml).toContain("<metronome>")
    expect(result.xml).toContain("<per-minute>120</per-minute>")
    expect(result.xml).not.toContain("undefined")
    expect(result.xml).not.toContain("NaN")
  })

  it("maps ticks through native measure anchors rather than nominal meter ticks", () => {
    const base = makeTiming(16, 1920)
    const timing: ProjectTiming = {
      ...base,
      anchors: base.anchors.map((anchor) => ({
        measure: anchor.measure,
        startSec: anchor.startSec / 2,
      })),
    }
    const track = makeTrack(1, 0, "Timing", [programEvent(0)])
    const input = {
      name: "Timing anchors",
      song: { timebase: TIMEBASE, tracks: [track] },
      midiClips: {
        "1": makeClip([{ tick: 480, duration: 480, noteNumber: 60 }]),
      },
      timing,
    }
    const result = exportHornetMusicXml(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // Half a native 1-second 4/4 measure = a half note in notation; using the
    // nominal 120 BPM tick length would have produced a quarter note.
    expect(result.xml).toContain("<type>half</type>")
    expect(result.xml).toContain("<duration>960</duration>")
    expect(result.xml).not.toContain("<type>16th</type>")
  })

  it("reports a non-staccato short note that is not on the snap grid", () => {
    const timing = makeTiming(16, 1920)
    const track = makeTrack(1, 0, "Bad", [programEvent(0)])
    const input = {
      name: "Off grid",
      song: { timebase: TIMEBASE, tracks: [track] },
      midiClips: {
        "1": makeClip([{ tick: 0, duration: 60, noteNumber: 60 }]),
      },
      timing,
    }
    const result = exportHornetMusicXml(input)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issueCount).toBe(1)
    expect(result.issues[0]?.code).toBe("grid-misaligned-end")
  })

  it("splits a syncopated dotted run at the half measure and beams the first half", () => {
    const timing = makeTiming(16, 1920)
    const track = makeTrack(1, 0, "Syncopation", [programEvent(0)])
    const input = {
      name: "Syncopation",
      song: { timebase: TIMEBASE, tracks: [track] },
      midiClips: {
        "1": makeClip([
          { tick: 0, duration: 360, noteNumber: 55 },
          { tick: 360, duration: 360, noteNumber: 55 },
          { tick: 720, duration: 360, noteNumber: 55 },
        ]),
      },
      timing,
    }
    const result = exportHornetMusicXml(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.xml).toContain('<beam number="1">begin</beam>')
    expect(result.xml).toContain('<beam number="1">continue</beam>')
    expect(result.xml).toContain('<beam number="1">end</beam>')
    expect((result.xml.match(/<beam number="1">/g) || []).length).toBe(3)
    expect(result.xml).toContain('<tie type="start"/>')
    expect(result.xml).toContain('<tie type="stop"/>')
  })

  it("splits a note crossing the middle of a 4/4 measure at the half bar", () => {
    const timing = makeTiming(16, 1920)
    const track = makeTrack(1, 0, "Half bar", [programEvent(0)])
    const input = {
      name: "Half bar",
      song: { timebase: TIMEBASE, tracks: [track] },
      midiClips: {
        "1": makeClip([{ tick: 720, duration: 480, noteNumber: 60 }]),
      },
      timing,
    }
    const result = exportHornetMusicXml(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const c4Notes = (result.xml.match(/<note>[\s\S]*?<\/note>/g) ?? []).filter(
      (block) =>
        block.includes("<step>C</step>") && block.includes("<octave>4</octave>"),
    )
    expect(c4Notes).toHaveLength(2)
    expect(c4Notes[0]).toContain('<tie type="start"/>')
    expect(c4Notes[1]).toContain('<tie type="stop"/>')
    for (const block of c4Notes) {
      expect(block).toContain("<type>eighth</type>")
      expect(block).not.toContain("<dot/>")
      expect(block).toContain("<duration>240</duration>")
    }
  })

  it("keeps a whole note intact at the middle of a 4/4 measure", () => {
    const timing = makeTiming(16, 1920)
    const track = makeTrack(1, 0, "Whole note", [programEvent(0)])
    const input = {
      name: "Whole note",
      song: { timebase: TIMEBASE, tracks: [track] },
      midiClips: {
        "1": makeClip([{ tick: 0, duration: 1920, noteNumber: 60 }]),
      },
      timing,
    }
    const result = exportHornetMusicXml(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const c4Notes = (result.xml.match(/<note>[\s\S]*?<\/note>/g) ?? []).filter(
      (block) =>
        block.includes("<step>C</step>") && block.includes("<octave>4</octave>"),
    )
    expect(c4Notes).toHaveLength(1)
    expect(c4Notes[0]).toContain("<type>whole</type>")
    expect(c4Notes[0]).not.toContain("<dot/>")
    expect(c4Notes[0]).not.toContain("<tie")
    expect(c4Notes[0]).not.toContain("<chord/>")
  })
})
