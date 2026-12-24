export interface NotePoint {
    readonly tick: number;
    readonly noteNumber: number;
}
export declare namespace NotePoint {
    const clamp: (point: NotePoint) => NotePoint;
    function equals(a: NotePoint, b: NotePoint): boolean;
    function sub(a: NotePoint, b: NotePoint): NotePoint;
    function add(a: NotePoint, b: NotePoint): NotePoint;
}
