"use client";

import { formatMoney, formatQty } from "@/lib/ui/format";
import { paymentMethodLabel } from "@/lib/validations/pos";
import { cn } from "@/lib/utils";

export type PosReceiptLine = {
  skuId: string;
  code: string;
  name: string;
  quantity: number;
  unitPrice: number;
  unitLabel?: string | null;
};

export type PosReceiptData = {
  receiptNumber: string;
  subtotal: number;
  discountAmount: number;
  grandTotal: number;
  amountTendered: number;
  changeDue: number;
  paymentMethod: string;
  paymentReference?: string | null;
  customerName?: string | null;
  lines: PosReceiptLine[];
  completedAt: string;
};

type Props = {
  storeName: string;
  receipt: PosReceiptData;
  className?: string;
};

export function PosReceipt({ storeName, receipt, className }: Props) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[22rem] border border-border bg-background p-4 text-foreground print:max-w-[80mm] print:border-0 print:p-0",
        className,
      )}
      data-pos-receipt
    >
      <div className="space-y-1 text-center text-sm">
        <p className="font-semibold tracking-wide">{storeName}</p>
        <p className="text-muted-foreground">Sales receipt</p>
        <p className="tabular-nums">{receipt.receiptNumber}</p>
        <p className="text-xs text-muted-foreground">
          {new Date(receipt.completedAt).toLocaleString()}
        </p>
        {receipt.customerName ? (
          <p className="text-xs text-muted-foreground">
            Customer: {receipt.customerName}
          </p>
        ) : null}
      </div>

      <table className="mt-4 w-full text-xs">
        <thead>
          <tr className="border-b border-border text-left">
            <th className="py-1 font-medium">Item</th>
            <th className="py-1 text-right font-medium">Amt</th>
          </tr>
        </thead>
        <tbody>
          {receipt.lines.map((line) => (
            <tr key={line.skuId} className="align-top">
              <td className="py-1.5 pr-2">
                <div>{line.name}</div>
                <div className="text-muted-foreground">
                  {line.code} · {formatQty(line.quantity)}
                  {line.unitLabel ? ` ${line.unitLabel}` : ""} ×{" "}
                  {formatMoney(line.unitPrice)}
                </div>
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {formatMoney(line.quantity * line.unitPrice)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
        <Row label="Subtotal" value={formatMoney(receipt.subtotal)} />
        {receipt.discountAmount > 0 ? (
          <Row
            label="Discount"
            value={`−${formatMoney(receipt.discountAmount)}`}
          />
        ) : null}
        <Row
          label="Total"
          value={`KES ${formatMoney(receipt.grandTotal)}`}
          strong
        />
        <Row
          label={paymentMethodLabel(receipt.paymentMethod)}
          value={formatMoney(receipt.amountTendered)}
        />
        {receipt.paymentReference ? (
          <Row label="Reference" value={receipt.paymentReference} />
        ) : null}
        {receipt.changeDue > 0 ? (
          <Row label="Change" value={formatMoney(receipt.changeDue)} />
        ) : null}
      </div>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        Thank you
      </p>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex justify-between gap-3 tabular-nums",
        strong && "font-semibold",
      )}
    >
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}
