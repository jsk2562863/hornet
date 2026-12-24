import { Track, } from "@signal-app/core";
import { describe, expect, it } from "vitest";
import { getArrangeNotesInTrack } from "./ArrangeNote";
describe("entities/ArrangeNote", () => {
    it("getArrangeNotesInTrack maps notes with track metadata and ignores non-note events", () => {
        const track = new Track();
        track.channel = 0; // a channel-less track is the conductor track, which drops note events
        const [note] = track.addEvents([
            {
                type: "channel",
                subtype: "note",
                tick: 10,
                duration: 20,
                noteNumber: 60,
                velocity: 100,
            },
        ]);
        track.addEvents([
            {
                type: "meta",
                subtype: "setTempo",
                tick: 20,
                microsecondsPerBeat: 500000,
            },
        ]);
        const trackId = 7;
        const trackIndex = 2;
        const arrangeNotes = getArrangeNotesInTrack(trackId, trackIndex)(track);
        expect(arrangeNotes.length).toBe(1);
        expect(arrangeNotes[0]).toMatchObject({
            id: note.id,
            tick: 10,
            duration: 20,
            trackId,
            trackIndex,
            event: {
                id: note.id,
            },
        });
    });
});
//# sourceMappingURL=ArrangeNote.test.js.map