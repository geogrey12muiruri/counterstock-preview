import { describe, expect, it } from "vitest";
import {
  isUnenforcedTrackingPolicy,
  isWritableTrackingPolicy,
  trackingPolicyLabel,
  TRACKING_POLICY_UNSUPPORTED_MESSAGE,
} from "@/lib/catalogue/tracking-policy";
import {
  createProductBodySchema,
  updateProductBodySchema,
} from "@/lib/validations/catalogue";

describe("tracking policy honesty (G5)", () => {
  it("treats only none as writable", () => {
    expect(isWritableTrackingPolicy("none")).toBe(true);
    expect(isWritableTrackingPolicy("lot")).toBe(false);
    expect(isWritableTrackingPolicy("serial")).toBe(false);
    expect(isUnenforcedTrackingPolicy("lot")).toBe(true);
  });

  it("labels legacy policies as not enforced", () => {
    expect(trackingPolicyLabel("lot")).toContain("not enforced");
    expect(trackingPolicyLabel("serial")).toContain("not enforced");
    expect(trackingPolicyLabel("none")).toBe("Not tracked");
  });

  it("rejects lot/serial on update when provided", () => {
    const rejected = updateProductBodySchema.safeParse({
      storeId: "st1",
      trackingPolicy: "lot",
    });
    expect(rejected.success).toBe(false);
    if (!rejected.success) {
      expect(rejected.error.issues[0]?.message).toBe(
        TRACKING_POLICY_UNSUPPORTED_MESSAGE,
      );
    }
  });

  it("allows update that omits trackingPolicy (legacy rows preserved)", () => {
    const ok = updateProductBodySchema.safeParse({
      storeId: "st1",
      name: "Renamed",
    });
    expect(ok.success).toBe(true);
  });

  it("allows update that clears tracking to none", () => {
    const ok = updateProductBodySchema.safeParse({
      storeId: "st1",
      trackingPolicy: "none",
    });
    expect(ok.success).toBe(true);
  });

  it("create defaults tracking to none", () => {
    const ok = createProductBodySchema.safeParse({
      name: "Widget",
      storeId: "st1",
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.trackingPolicy).toBe("none");
  });
});
