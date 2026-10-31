import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { isDatabaseUnavailableError } from "./errors";

describe("isDatabaseUnavailableError", () => {
  it("treats client initialization failures as unavailable", () => {
    const error = new Prisma.PrismaClientInitializationError(
      "Can't reach database server at `localhost:5435`",
      "6.19.3",
    );
    expect(isDatabaseUnavailableError(error)).toBe(true);
  });

  it("treats connectivity request codes as unavailable", () => {
    const error = new Prisma.PrismaClientKnownRequestError("unreachable", {
      code: "P1001",
      clientVersion: "6.19.3",
    });
    expect(isDatabaseUnavailableError(error)).toBe(true);
  });

  it("does not treat data errors as unavailable", () => {
    const error = new Prisma.PrismaClientKnownRequestError("unique", {
      code: "P2002",
      clientVersion: "6.19.3",
    });
    expect(isDatabaseUnavailableError(error)).toBe(false);
  });

  it("does not treat plain errors as unavailable", () => {
    expect(isDatabaseUnavailableError(new Error("boom"))).toBe(false);
    expect(isDatabaseUnavailableError("boom")).toBe(false);
  });
});
