import { Track } from "./Track";
export declare function conductorTrack(name?: string): Track;
export declare const resetTrackMIDIEvents: (channel: number) => (import("midifile-ts").TrackNameEvent | import("midifile-ts").ProgramChangeEvent | import("midifile-ts").PitchBendEvent | import("midifile-ts").ControllerEvent)[];
export declare function emptyTrack(channel: number): Track;
