import {expect, test} from "vitest";
import {load} from "../support/load.mjs";

const {mediaCore} = await load("media/media-core");

test("each playback class outranks all tie breakers of the preceding class", () => {
  const classes = [
    [true, true, false, 1, 4, 1],
    [false, false, false, 1, 4, 1],
    [false, true, true, 1, 4, 1],
    [false, true, false, 1, 4, 1]
  ];
  let last = -1;
  for (const state of classes) {
    for (const active of [false, true]) for (const retained of [false, true]) for (const current of [false, true]) {
      const rank = mediaCore.rank(...state, active, retained, current);
      expect(rank > last).toBeTruthy();
      last = rank;
    }
  }
  for (const values of [[0, 4, 1], [1, 2, 1], [1, 4, 0]]) {
    expect(mediaCore.rank(false, true, false, ...values, false, false, false)).toBe(mediaCore.rank(...classes[2], false, false, false));
  }
});

test("seek ignores disjoint ranges and keeps the first equally close boundary", () => {
  const nearest = (best, start, end) => mediaCore.nearest(best, 5, 1, 9, start, end);
  expect(Number.isNaN(nearest(NaN, 10, 12))).toBeTruthy();
  expect(nearest(nearest(NaN, 7, 12), 0, 3)).toBe(7);
  expect(nearest(nearest(NaN, 0, 3), 7, 12)).toBe(3);
});

test("media calculations preserve signed zero, missing bounds and invalid ranges", () => {
  expect(mediaCore.clamp(-0, 0, 10)).toBe(0);
  expect(mediaCore.project(2, 2500, 1000, 2, 0, NaN)).toBe(5);
  expect(mediaCore.nearest(3, 5, 0, 10, NaN, 6)).toBe(3);
  expect(mediaCore.nearest(3, 5, 0, 10, 4, NaN)).toBe(3);
});
