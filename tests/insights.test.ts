import { describe, expect, it } from "vitest";
import {
  cumulativeByMonth,
  monthKeys,
  monthlyCounts,
  planFunnel,
  searchVariants,
  wordFrequencies,
} from "@/lib/insights";

describe("wordFrequencies", () => {
  it("counts words case-insensitively and drops Uzbek filler words", () => {
    const words = wordFrequencies([
      "Eksport va sarmoya uchun qo'shma korxona",
      "eksport bilan sarmoya",
      "Eksport",
    ]);
    expect(words[0]).toEqual({ text: "eksport", count: 3 });
    expect(words[1]).toEqual({ text: "sarmoya", count: 2 });
    expect(words.map((w) => w.text)).not.toContain("va");
    expect(words.map((w) => w.text)).not.toContain("uchun");
    expect(words.map((w) => w.text)).not.toContain("bilan");
  });

  it("treats the different Uzbek apostrophes as one letter", () => {
    const words = wordFrequencies(["qoʻshma", "qo‘shma", "qo'shma", "qo`shma"]);
    expect(words).toEqual([{ text: "qo'shma", count: 4 }]);
  });

  it("skips numbers and very short tokens", () => {
    const words = wordFrequencies(["2026 yil 15 mln AB to'lov"]);
    expect(words.map((w) => w.text)).toEqual(["to'lov"]);
  });

  it("returns at most `limit` words, most frequent first, ties alphabetical", () => {
    const words = wordFrequencies(["beta alfa gamma alfa beta delta"], 3);
    expect(words).toEqual([
      { text: "alfa", count: 2 },
      { text: "beta", count: 2 },
      { text: "delta", count: 1 },
    ]);
  });
});

describe("monthKeys", () => {
  it("lists the last n months ending with the current one", () => {
    expect(monthKeys(new Date("2026-02-15T10:00:00Z"), 4)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
});

describe("cumulativeByMonth", () => {
  it("adds sums month by month and carries earlier money into the first month", () => {
    const months = ["2026-01", "2026-02", "2026-03"];
    const rows = [
      { at: new Date("2025-12-20T00:00:00Z"), amount: 5 },
      { at: new Date("2026-01-03T00:00:00Z"), amount: 10 },
      { at: new Date("2026-03-09T00:00:00Z"), amount: 7 },
    ];
    expect(cumulativeByMonth(rows, months)).toEqual([
      { month: "2026-01", added: 15, total: 15 },
      { month: "2026-02", added: 0, total: 15 },
      { month: "2026-03", added: 7, total: 22 },
    ]);
  });
});

describe("monthlyCounts", () => {
  it("counts rows per group and month, ignoring months outside the window", () => {
    const months = ["2026-01", "2026-02"];
    const rows = [
      { group: "A", at: new Date("2026-01-05T00:00:00Z") },
      { group: "A", at: new Date("2026-01-20T00:00:00Z") },
      { group: "B", at: new Date("2026-02-01T00:00:00Z") },
      { group: "B", at: new Date("2025-06-01T00:00:00Z") },
    ];
    expect(monthlyCounts(rows, months)).toEqual([
      { group: "A", counts: [2, 0], total: 2 },
      { group: "B", counts: [0, 1], total: 1 },
    ]);
  });
});

describe("planFunnel", () => {
  it("counts how many plans reached each stage", () => {
    const d = new Date();
    const funnel = planFunnel([
      { submittedAt: null, approvedAt: null, reportedAt: null, completedAt: null },
      { submittedAt: d, approvedAt: null, reportedAt: null, completedAt: null },
      { submittedAt: d, approvedAt: d, reportedAt: d, completedAt: null },
      { submittedAt: d, approvedAt: d, reportedAt: d, completedAt: d },
    ]);
    expect(funnel.map((s) => s.count)).toEqual([4, 3, 2, 2, 1]);
  });
});

describe("searchVariants", () => {
  it("returns the text as is when it has no apostrophe", () => {
    expect(searchVariants("eksport")).toEqual(["eksport"]);
  });

  it("spells the apostrophe every way Uzbek text stores it", () => {
    expect(searchVariants("qo'shma")).toEqual(["qo'shma", "qoʻshma", "qo’shma", "qo‘shma", "qoʼshma", "qo`shma"]);
  });

  it("normalises the input apostrophe first", () => {
    expect(searchVariants("qoʻshma")[0]).toBe("qo'shma");
  });
});
