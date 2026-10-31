import { describe, expect, it } from "vitest";
import {
  freePlanSeatLimit,
  freePlanStoreLimit,
  isSelfServeEnabled,
  SELF_SERVE_SIGNUP_PLAN,
} from "@/lib/onboarding/self-serve";

describe("self-serve onboarding policy", () => {
  it("keeps Free plan caps; public signup gated by env", () => {
    expect(SELF_SERVE_SIGNUP_PLAN).toBe("free");
    expect(freePlanStoreLimit()).toBe(1);
    expect(freePlanSeatLimit()).toBe(2);
    // Default test env does not set SELF_SERVE_ENABLED=true
    expect(isSelfServeEnabled()).toBe(false);
  });
});
