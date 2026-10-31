import { describe, expect, it } from "vitest";
import { normalizeProductDisplayName } from "@/lib/catalogue/display-name";

describe("normalizeProductDisplayName", () => {
  it("title-cases all-caps names and preserves units", () => {
    expect(normalizeProductDisplayName("ACTRAPID 100IU 10ML (human)")).toBe(
      "Actrapid 100IU 10ML (Human)",
    );
  });

  it("normalizes dimension asterisks and mixed case", () => {
    expect(normalizeProductDisplayName("BIOGRAS 10CM *10CM")).toBe(
      "Biogras 10CM × 10CM",
    );
  });

  it("spaces slashes and softens < quantities", () => {
    expect(
      normalizeProductDisplayName("Betadine/Povidone Iodine <100mls"),
    ).toBe("Betadine / Povidone Iodine < 100MLS");
  });

  it("preserves gauge codes and spaces attached parentheses", () => {
    expect(
      normalizeProductDisplayName("Brannular G18 - 100's(green)"),
    ).toBe("Brannular G18 - 100's (Green)");
  });

  it("collapses whitespace", () => {
    expect(normalizeProductDisplayName("  AIRWAY   GUEDEL  ")).toBe(
      "Airway Guedel",
    );
  });
});
