import { Track } from "@signal-app/core";
import { TrackControlEditor } from "./TrackControlEditor";
export const createTrackControlEditor = (type = { type: "controller", controllerType: 11 }) => {
    const track = new Track();
    return new TrackControlEditor(track, type);
};
//# sourceMappingURL=testUtils.js.map