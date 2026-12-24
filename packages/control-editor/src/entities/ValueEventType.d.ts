export type ValueEventType = {
    type: "pitchBend";
} | {
    type: "controller";
    controllerType: number;
};
export declare namespace ValueEventType {
    const getEventFactory: (t: ValueEventType) => (value: number) => import("midifile-ts").PitchBendEvent | import("midifile-ts").ControllerEvent;
    const getEventPredicate: (t: ValueEventType) => ((e: import("@signal-app/core").TrackEvent) => e is import("@signal-app/core").TrackEventOf<import("midifile-ts").PitchBendEvent>) | ((e: import("@signal-app/core").TrackEvent) => e is import("@signal-app/core").TrackEventOf<import("midifile-ts").ControllerEvent>);
    const getValueRange: (t: ValueEventType) => {
        min: number;
        max: number;
    };
    const toDisplayValue: (t: ValueEventType, value: number) => number;
    const fromDisplayValue: (t: ValueEventType, value: number) => number;
    const getDisplayValueRange: (t: ValueEventType) => {
        min: number;
        max: number;
    };
    const equals: (item: ValueEventType, other: ValueEventType) => boolean;
}
