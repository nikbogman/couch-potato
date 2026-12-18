import { expect, test } from "bun:test";
import { morphProgress } from "./Lists";

test("the squares turn into pills over exactly the scroll that brings a square's bottom down to the pill's", () => {
  // A 170px square, a 38px pill, 8px above it: 124px of scroll.
  expect(morphProgress(-10, 170, 38, 8)).toBe(0);
  expect(morphProgress(62, 170, 38, 8)).toBe(0.5);
  expect(morphProgress(124, 170, 38, 8)).toBe(1);
  expect(morphProgress(500, 170, 38, 8)).toBe(1);
  // At any point the pill's bottom (8p + 170 - 132p) is the square's (170 - scrolled).
  const p = morphProgress(31, 170, 38, 8);
  expect(8 * p + 170 + (38 - 170) * p).toBeCloseTo(170 - 31);
});
