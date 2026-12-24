export const getTrackOrThrow = (song, trackId) => {
    const track = song.getTrack(trackId);
    if (track === undefined) {
        throw new Error(`Track ${trackId} not found`);
    }
    return track;
};
//# sourceMappingURL=getTrackOrThrow.js.map