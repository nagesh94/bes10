import { describe, expect, it } from "vitest";
import { installDeadline } from "./deadline";

describe("installDeadline", () => {
  it("has nothing to count from without a submission date", () => {
    expect(installDeadline(null, null, "2026-12-06")).toEqual({ kind: "none" });
  });

  it("is due 45 days after submission", () => {
    const d = installDeadline("2026-11-21", null, "2026-12-06");
    expect(d).toMatchObject({ kind: "open", dueOn: "2027-01-05", daysLeft: 30, level: "ok" });
  });

  it.each([
    ["2026-10-29", 7, "soon"], // 38 days in
    ["2026-10-26", 4, "urgent"], // Krishna Devi
    ["2026-10-22", 0, "urgent"], // due today
    ["2026-10-21", -1, "overdue"],
    ["2026-07-07", -107, "overdue"], // Meera Kashyap
  ])("submitted %s → %i days left, %s", (submitted, daysLeft, level) => {
    expect(installDeadline(submitted, null, "2026-12-06")).toMatchObject({ kind: "open", daysLeft, level });
  });

  it("stops once installation is on the portal, and says how late it was", () => {
    expect(installDeadline("2026-06-05", "2026-07-22", "2026-12-06")).toEqual({
      kind: "done",
      on: "2026-07-22",
      tookDays: 47,
      late: 2,
    });
    expect(installDeadline("2026-08-02", "2026-08-23", "2026-12-06")).toMatchObject({ late: 0 });
  });
});
