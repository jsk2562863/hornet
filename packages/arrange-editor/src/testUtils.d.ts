import { type NoteEvent, Song, Track, type TrackEventOf } from "@signal-app/core";
import type { ControllerEvent } from "midifile-ts";
import { SongArrangeEditor } from "./SongArrangeEditor";
export declare const createSongArrangeEditor: (trackCount?: number) => {
    editor: SongArrangeEditor;
    song: Song;
    tracks: readonly Track[];
};
export declare const addNoteToTrack: (track: Track, note: {
    tick: number;
    duration?: number;
    noteNumber?: number;
}) => NoteEvent;
export declare const addControllerToTrack: (track: Track, controller: {
    tick: number;
    value?: number;
}) => TrackEventOf<ControllerEvent>;
