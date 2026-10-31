"use client";

import { useCallback, useEffect, useState } from "react";
import { BarcodeCameraScanner } from "@/components/scanning/BarcodeCameraScanner";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

type BarcodeRow = {
  id: string;
  value: string;
  symbology: string;
  source: string;
};

type Props = {
  productId: string;
  storeId: string;
  canWrite: boolean;
};

export function ProductBarcodePanel({ productId, storeId, canWrite }: Props) {
  const [barcodes, setBarcodes] = useState<BarcodeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams({ storeId });
      const res = await fetch(
        `/api/catalogue/products/${productId}/barcodes?${sp}`,
      );
      const data = (await res.json()) as {
        barcodes?: BarcodeRow[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not load barcodes.");
        setBarcodes([]);
        return;
      }
      setBarcodes(data.barcodes ?? []);
    } finally {
      setLoading(false);
    }
  }, [productId, storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function register(raw: string, source: "MANUAL" | "CAMERA" | "SCANNER") {
    const trimmed = raw.trim();
    if (!trimmed || pending) return;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/catalogue/products/${productId}/barcodes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId, value: trimmed, source }),
      });
      const data = (await res.json()) as {
        barcode?: BarcodeRow;
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not register barcode.");
        return;
      }
      setValue("");
      setCameraOpen(false);
      setMessage(`Registered ${data.barcode?.value ?? trimmed}.`);
      await load();
    } finally {
      setPending(false);
    }
  }

  async function remove(barcodeId: string) {
    if (pending) return;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const sp = new URLSearchParams({ storeId });
      const res = await fetch(
        `/api/catalogue/products/${productId}/barcodes/${barcodeId}?${sp}`,
        { method: "DELETE" },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not remove barcode.");
        return;
      }
      setMessage("Barcode removed.");
      await load();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Barcodes</h3>
          <p className="text-xs text-muted-foreground">
            Optional identifiers for camera and hardware scanners. SKU code stays
            separate.
          </p>
        </div>
        {canWrite ? (
          <button
            type="button"
            className={BTN_GHOST}
            onClick={() => setCameraOpen(true)}
            disabled={pending}
          >
            Scan with camera
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading barcodes…</p>
      ) : barcodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No barcodes registered.</p>
      ) : (
        <ul className="divide-y divide-border border border-border">
          {barcodes.map((b) => (
            <li
              key={b.id}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <span>
                <span className="font-medium tabular-nums text-foreground">
                  {b.value}
                </span>{" "}
                <span className="text-xs text-muted-foreground">
                  {b.symbology.replaceAll("_", "-")} · {b.source.toLowerCase()}
                </span>
              </span>
              {canWrite ? (
                <button
                  type="button"
                  className={BTN_GHOST}
                  disabled={pending}
                  onClick={() => void remove(b.id)}
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void register(value, "MANUAL");
          }}
        >
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
            <span className={FIELD_LABEL}>Add barcode</span>
            <input
              className={FIELD_INPUT}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Scan or type barcode"
              autoComplete="off"
              disabled={pending}
              onKeyDown={(e) => {
                if (e.key === "Enter" && value.trim()) {
                  // Hardware wedges terminate with Enter — prevent double form quirks.
                  e.preventDefault();
                  void register(value, "SCANNER");
                }
              }}
            />
          </label>
          <button type="submit" className={BTN_PRIMARY} disabled={pending || !value.trim()}>
            Register
          </button>
        </form>
      ) : null}

      {error ? <p className="text-sm text-rose-700">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-700">{message}</p> : null}

      <BarcodeCameraScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={(v) => {
          void register(v, "CAMERA");
        }}
      />
    </div>
  );
}
