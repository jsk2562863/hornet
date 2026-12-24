import { Track } from "@signal-app/core";
import { TrackNoteMapper } from "./TrackNoteMapper";
export const createTrackNoteMapper = () => {
    const track = new Track();
    track.channel = 0;
    return new TrackNoteMapper(track);
};
//# sourceMappingURL=testUtils.js.map