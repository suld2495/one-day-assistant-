import { describe, expect, it } from "vitest";
import { lengthUntil, scheduleTime } from "./schedule-time";
describe("schedule form", () => {
  it("keeps a duration when the start moves and recalculates it on end changes", () => {
    const minutes = lengthUntil(840, "15:15");
    expect(minutes).toBe(75);
    expect(scheduleTime(900, minutes).endText).toBe("16:15");
    expect(scheduleTime(0, 30).endText).toBe("00:30");
  });
  it("accepts an end at midnight and prevents spilling into another day", () => {
    expect(lengthUntil(1425, "00:00")).toBe(15);
    expect(scheduleTime(1425, 15)).toEqual({
      error: "",
      endText: "00:00",
      midnight: true,
    });
    expect(scheduleTime(1425, 16).error).toBeTruthy();
  });
  it("distinguishes clearing the end from an invalid end", () => {
    expect(lengthUntil(600, "")).toBe(0);
    expect(scheduleTime(600, 0)).toEqual({
      error: "",
      midnight: false,
      endText: "",
    });
    for (const end of ["09:15", "10:00"])
      expect(scheduleTime(600, lengthUntil(600, end)).error).toBeTruthy();
  });
});
