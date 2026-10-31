"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import {
  BTN_PRIMARY,
  CREATE_STRIP,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

type StoreSettingsFormProps = {
  storeId: string;
  initialName: string;
  initialCode: string | null;
  initialStatus: string;
};

export function StoreSettingsForm({
  storeId,
  initialName,
  initialCode,
  initialStatus,
}: StoreSettingsFormProps) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState(initialCode ?? "");
  const [status, setStatus] = useState(initialStatus);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setPending(true);
    try {
      const res = await fetch(`/api/stores/${storeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim() === "" ? null : code.trim(),
          status,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        store?: { name: string; code: string | null; status: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Could not update store.");
        return;
      }
      if (data.store) {
        setName(data.store.name);
        setCode(data.store.code ?? "");
        setStatus(data.store.status);
      }
      setMessage("Store details saved.");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Store settings"
          description="Correct the store name or code if something was entered wrong. Code must be unique within your organization."
        />
      }
    >
      <form onSubmit={onSubmit} className="max-w-lg space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="settings-name" className={FIELD_LABEL}>
            Store name
          </label>
          <input
            id="settings-name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={pending}
            className={FIELD_INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="settings-code" className={FIELD_LABEL}>
            Code (optional — leave blank to clear)
          </label>
          <input
            id="settings-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="NBO-01"
            disabled={pending}
            className={FIELD_INPUT}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="settings-status" className={FIELD_LABEL}>
            Status
          </label>
          <select
            id="settings-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            disabled={pending}
            className={FIELD_INPUT}
          >
            <option value="active">active</option>
            <option value="inactive">inactive</option>
          </select>
        </div>
        <div className={CREATE_STRIP}>
          <button type="submit" disabled={pending} className={BTN_PRIMARY}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>

      {error ? (
        <FlashMessage tone="danger" className="mt-3">
          {error}
        </FlashMessage>
      ) : null}
      {message ? (
        <FlashMessage tone="success" className="mt-3">
          {message}
        </FlashMessage>
      ) : null}
    </PageScaffold>
  );
}