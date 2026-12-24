import type { Track } from "@signal-app/core";
import { type MeasureProvider, SongRulerEditor } from "./SongRulerEditor";
export declare const createRulerEditor: (song: MeasureProvider, conductorTrack: Track) => SongRulerEditor;
export type RulerEditor = ReturnType<typeof createRulerEditor>;
