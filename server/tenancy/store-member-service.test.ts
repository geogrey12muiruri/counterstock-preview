import { describe, expect, it } from "vitest";
import {
  canAssignAsStoreMember,
  wouldLeaveStoreWithoutOwner,
} from "@/server/tenancy/store-member-service";
import { updateStoreBodySchema } from "@/server/tenancy/store-service";

describe("canAssignAsStoreMember", () => {
  it("allows staff roles only", () => {
    expect(canAssignAsStoreMember("admin")).toBe(true);
    expect(canAssignAsStoreMember("user")).toBe(true);
  });

  it("rejects portal / unknown roles", () => {
    expect(canAssignAsStoreMember("client")).toBe(false);
    expect(canAssignAsStoreMember("supplier")).toBe(false);
    expect(canAssignAsStoreMember(null)).toBe(false);
    expect(canAssignAsStoreMember("")).toBe(false);
  });
});

describe("wouldLeaveStoreWithoutOwner", () => {
  const soleOwner = [{ userId: "a", memberRole: "owner" as const }];
  const twoOwners = [
    { userId: "a", memberRole: "owner" as const },
    { userId: "b", memberRole: "owner" as const },
    { userId: "c", memberRole: "operator" as const },
  ];

  it("blocks removing or demoting the sole owner", () => {
    expect(wouldLeaveStoreWithoutOwner(soleOwner, "a", "remove")).toBe(true);
    expect(wouldLeaveStoreWithoutOwner(soleOwner, "a", "demote")).toBe(true);
  });

  it("allows remove/demote when another owner exists", () => {
    expect(wouldLeaveStoreWithoutOwner(twoOwners, "a", "remove")).toBe(false);
    expect(wouldLeaveStoreWithoutOwner(twoOwners, "a", "demote")).toBe(false);
  });

  it("ignores operators", () => {
    expect(wouldLeaveStoreWithoutOwner(twoOwners, "c", "remove")).toBe(false);
    expect(wouldLeaveStoreWithoutOwner(twoOwners, "c", "demote")).toBe(false);
  });
});

describe("updateStoreBodySchema", () => {
  it("accepts name and clearable code", () => {
    const parsed = updateStoreBodySchema.safeParse({
      name: "  CBD  ",
      code: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("CBD");
      expect(parsed.data.code).toBeNull();
    }
  });

  it("rejects empty patch", () => {
    expect(updateStoreBodySchema.safeParse({}).success).toBe(false);
  });
});
