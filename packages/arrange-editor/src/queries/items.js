import { isEventInRange, Range } from "@signal-app/core";
// Only notes are drawn in the arrange view, so this is the display-side
// query. Selection and mutation deliberately work on every event type.
export const listNotes = (editor) => editor.getArrangeNotes();
// returns { trackIndex: [eventId] } for every event in the selected tick
// range, whatever its type — a controller point inside the range travels
// with the selection just like a note does.
export const getEventIdsInSelection = (selection) => (editor) => {
    const tickRange = Range.create(selection.fromTick, selection.toTick);
    const ids = {};
    for (let trackIndex = selection.fromTrackIndex; trackIndex < selection.toTrackIndex; trackIndex++) {
        ids[trackIndex] = editor
            .getEvents(trackIndex)
            .filter(isEventInRange(tickRange))
            .map((e) => e.id);
    }
    return ids;
};
export const getEventsInSelection = (selection) => (editor) => {
    const idsByTrackIndex = getEventIdsInSelection(selection)(editor);
    const events = {};
    for (const trackIndexStr in idsByTrackIndex) {
        const trackIndex = parseInt(trackIndexStr, 10);
        events[trackIndex] = idsByTrackIndex[trackIndex]
            .map((id) => editor.getEventById(trackIndex, id))
            .filter((e) => e !== undefined);
    }
    return events;
};
export const hasEventsInSelection = (selection) => (editor) => Object.values(getEventIdsInSelection(selection)(editor)).some((ids) => ids.length > 0);
export const getEventsClipboardData = (selection) => (editor) => {
    const eventsByTrackIndex = getEventsInSelection(selection)(editor);
    const events = {};
    for (const trackIndexStr in eventsByTrackIndex) {
        const trackIndex = parseInt(trackIndexStr, 10);
        events[trackIndex] = eventsByTrackIndex[trackIndex].map((e) => ({
            ...e,
            tick: e.tick - selection.fromTick,
        }));
    }
    return {
        type: "arrange_events",
        events,
        selectedTrackIndex: selection.fromTrackIndex,
    };
};
//# sourceMappingURL=items.js.map