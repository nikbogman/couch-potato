import { expect, test } from "bun:test";
import { nextPlayer } from "./preferred";

test("the Player button wraps; with one player it stays put", () => {
  expect(nextPlayer("self")).toBe("self");
});
