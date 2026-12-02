import { describe, expect, it } from "vitest";
import { addDays, addYears, computeDue, todayIST } from "./schedule";

const base = {
  today: "2026-03-01",
  active: true,
  minDays: 30,
  maxDays: 45,
  pausedUntil: null,
  startDate: null,
  lastCycleDate: null,
  scheduledOn: null,
};

describe("service due window", () => {
  it("counts from commissioning before any visit", () => {
    const d = computeDue({ ...base, startDate: "2026-01-01" });
    expect(d.dueFrom).toBe("2026-01-31");
    expect(d.dueBy).toBe("2026-02-15");
    expect(d.state).toBe("OVERDUE");
    expect(d.days).toBe(-14);
  });

  it("is due inside the 30–45 day window", () => {
    expect(computeDue({ ...base, lastCycleDate: "2026-01-25" }).state).toBe("DUE");
  });

  it("is soon within a week of the window", () => {
    expect(computeDue({ ...base, lastCycleDate: "2026-02-05" }).state).toBe("SOON");
    expect(computeDue({ ...base, lastCycleDate: "2026-02-20" }).state).toBe("UPCOMING");
  });

  it("pause, booking and opt-out win over the window", () => {
    const over = { ...base, lastCycleDate: "2025-10-01" };
    expect(computeDue({ ...over, pausedUntil: "2026-03-10" }).state).toBe("PAUSED");
    expect(computeDue({ ...over, pausedUntil: "2026-02-10" }).state).toBe("OVERDUE");
    expect(computeDue({ ...over, scheduledOn: "2026-03-04" }).state).toBe("SCHEDULED");
    expect(computeDue({ ...over, active: false }).state).toBe("OFF");
  });

  it("asks for a first visit with nothing to count from", () => {
    expect(computeDue(base).state).toBe("FIRST");
  });

  it("does date arithmetic without timezone drift", () => {
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(addYears("2028-02-29", 1)).toBe("2029-02-28");
    expect(todayIST(new Date("2026-03-01T20:00:00Z"))).toBe("2026-03-02");
  });
});
