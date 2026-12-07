import { describe, expect, it } from "vitest";
import { slices } from "./pomodoro";

describe("slices", () => {
  it("keeps one stretch when the task was never switched", () => {
    expect(slices(undefined, 1500, "a")).toEqual([{ task: "a", seconds: 1500 }]);
  });

  it("splits where the task changed, each stretch to its own task", () => {
    expect(slices([{ at: 0, task: "a" }, { at: 600, task: "b" }], 1500, "a")).toEqual([
      { task: "a", seconds: 600 },
      { task: "b", seconds: 900 },
    ]);
  });

  it("keeps the last of two switches made at the same moment", () => {
    expect(
      slices(
        [
          { at: 0, task: "a" },
          { at: 300, task: "b" },
          { at: 300, task: "c" },
        ],
        900,
        "a",
      ),
    ).toEqual([
      { task: "a", seconds: 300 },
      { task: "c", seconds: 600 },
    ]);
  });

  it("folds a scrap under half a minute into the stretch before it", () => {
    expect(slices([{ at: 0, task: "a" }, { at: 890, task: "b" }], 900, "a")).toEqual([{ task: "a", seconds: 900 }]);
  });
});
