export const getEventsByIdsOrAll = (ids) => (track) => {
    if (ids.length === 0) {
        return [...track.getEvents()];
    }
    return [...track.getEventsByIds(ids)].sort((a, b) => a.tick - b.tick);
};
//# sourceMappingURL=queries.js.map