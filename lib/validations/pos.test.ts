import { describe, expect, it } from "vitest";
import {
  mapPosCheckoutValidationError,
  posCheckoutBodySchema,
} from "@/lib/validations/pos";

describe("mapPosCheckoutValidationError", () => {
  it("maps quantity failures to INVALID_QUANTITY", () => {
    const parsed = posCheckoutBodySchema.safeParse({
      lines: [{ skuId: "s1", quantity: 1.00001 }],
      paymentMethod: "CASH",
      amountTendered: 10,
      idempotencyKey: "idem-key-01",
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const mapped = mapPosCheckoutValidationError(parsed.error);
    expect(mapped.code).toBe("INVALID_QUANTITY");
  });

  it("maps payment method failures to PAYMENT_INVALID", () => {
    const parsed = posCheckoutBodySchema.safeParse({
      lines: [{ skuId: "s1", quantity: 1 }],
      paymentMethod: "CHEQUE",
      amountTendered: 10,
      idempotencyKey: "idem-key-01",
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const mapped = mapPosCheckoutValidationError(parsed.error);
    expect(mapped.code).toBe("PAYMENT_INVALID");
  });

  it("maps idempotency key failures to INVALID_IDEMPOTENCY_KEY", () => {
    const parsed = posCheckoutBodySchema.safeParse({
      lines: [{ skuId: "s1", quantity: 1 }],
      paymentMethod: "CASH",
      amountTendered: 10,
      idempotencyKey: "short",
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const mapped = mapPosCheckoutValidationError(parsed.error);
    expect(mapped.code).toBe("INVALID_IDEMPOTENCY_KEY");
  });

  it("maps other body failures to VALIDATION_ERROR", () => {
    const parsed = posCheckoutBodySchema.safeParse({
      lines: [],
      paymentMethod: "CASH",
      amountTendered: 10,
      idempotencyKey: "idem-key-01",
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const mapped = mapPosCheckoutValidationError(parsed.error);
    expect(mapped.code).toBe("VALIDATION_ERROR");
  });
});
