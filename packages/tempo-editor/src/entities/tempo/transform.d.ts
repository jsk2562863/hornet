import { type TrackEventOf } from "@signal-app/core";
import type { SetTempoEvent } from "midifile-ts";
import type { TempoItem } from "./TempoItem";
export declare const setTempoEventToTempoItem: (event: TrackEventOf<SetTempoEvent>) => TempoItem;
export declare const tempoItemToSetTempoEvent: (item: TempoItem) => TrackEventOf<SetTempoEvent>;
export declare const moveTempoItem: (deltaTick: number, deltaValue: number, maxBPM: number) => (item: TempoItem) => TempoItem;
