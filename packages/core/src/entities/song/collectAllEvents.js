import { deassemble as deassembleNote } from "../../midi/noteAssembler";
export const convertTrackEvents = (events, channel, trackId) => events
    .filter((e) => !(e.isRecording === true))
    .flatMap((e) => deassembleNote(e))
    .map((e) => ({
    ...e,
    channel,
    trackId,
}));
export const collectAllEvents = (tracks) => tracks.flatMap((t) => convertTrackEvents(t.events, t.channel, t.id));
//# sourceMappingURL=collectAllEvents.js.map