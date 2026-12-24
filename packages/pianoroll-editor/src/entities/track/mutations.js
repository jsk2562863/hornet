export const addNote = (note) => (track) => track.addEvent({
    ...note,
    type: "channel",
    subtype: "note",
});
export const updateNote = (id, update) => (track) => track.updateEvent(id, update);
//# sourceMappingURL=mutations.js.map