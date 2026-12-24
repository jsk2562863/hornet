import { type Observable } from "@signal-app/observable";
export declare class SongStore {
    _song: import("..").Song;
    readonly onSongChanged: Observable;
    private readonly _onSongChanged;
    constructor();
    get song(): import("..").Song;
    set song(song: import("..").Song);
    serialize(): {
        tracks: {
            id: import("..").TrackId;
            _events: {
                lastEventId: number;
                array?: import("..").TrackEvent[];
                descending?: boolean;
                lookupMap?: import("..").TrackEvent[];
            };
            channel: number | undefined;
            endOfTrack: number;
        }[];
        name: string;
        filepath: string;
        timebase: number;
        lastTrackId: number;
        isSaved: boolean;
    };
}
