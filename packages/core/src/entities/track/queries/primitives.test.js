import { describe, expect, it } from "vitest";
import { TickOrderedArray } from "../../../data/OrdererdArray/TickOrderedArray";
import { addEvent } from "../mutations";
import { getAll } from "./primitives";
describe("track queries/primitives", () => {
    it("getAll returns all events in track order", () => {
        const events = new TickOrderedArray();
        const first = addEvent({
            type: "channel",
            subtype: "note",
            tick: 10,
            duration: 20,
            noteNumber: 60,
            velocity: 100,
        })(events);
        const second = addEvent({
            type: "channel",
            subtype: "note",
            tick: 30,
            duration: 10,
            noteNumber: 62,
            velocity: 100,
        })(events);
        const result = getAll()(events);
        expect(result.map((event) => event.id)).toStrictEqual([first.id, second.id]);
    });
});
//# sourceMappingURL=primitives.test.js.map