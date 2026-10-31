import { describe, expect, it } from "vitest";
import { resolveStatus, statusLabel, statusSemantic } from "@/lib/ui/status";

describe("resolveStatus", () => {
  it("maps inventory health", () => {
    expect(resolveStatus("ok")).toMatchObject({
      label: "OK",
      semantic: "success",
    });
    expect(resolveStatus("LOW")).toMatchObject({
      label: "Low",
      semantic: "warning",
    });
    expect(resolveStatus("zero")).toMatchObject({
      label: "Zero",
      semantic: "danger",
    });
  });

  it("maps sales order statuses", () => {
    expect(statusSemantic("DRAFT")).toBe("neutral");
    expect(statusSemantic("CONFIRMED")).toBe("info");
    expect(statusSemantic("FULFILLED")).toBe("success");
    expect(statusSemantic("CANCELLED")).toBe("danger");
  });

  it("maps purchase order statuses", () => {
    expect(statusLabel("ORDERED")).toBe("Ordered");
    expect(statusLabel("PARTIALLY_RECEIVED")).toBe("Partially received");
    expect(statusSemantic("RECEIVED")).toBe("success");
  });

  it("maps transfer statuses", () => {
    expect(statusLabel("IN_TRANSIT")).toBe("In transit");
    expect(statusSemantic("COMPLETED")).toBe("success");
  });

  it("maps entity lifecycle", () => {
    expect(statusSemantic("active")).toBe("success");
    expect(statusSemantic("inactive")).toBe("warning");
    expect(statusSemantic("discontinued")).toBe("danger");
    expect(statusSemantic("archived")).toBe("neutral");
  });

  it("includes presentation classes", () => {
    const p = resolveStatus("CANCELLED");
    expect(p.className).toContain("text-danger");
  });

  it("falls back neutrally for unknown values", () => {
    const p = resolveStatus("WEIRD_STATE");
    expect(p.semantic).toBe("neutral");
    expect(p.label).toBe("WEIRD_STATE");
  });
});
