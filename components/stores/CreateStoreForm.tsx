"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthTextField } from "@/components/auth/AuthFields";
import { AUTH_SUBMIT_BUTTON } from "@/components/auth/auth-glass-styles";

type CreateStoreFormProps = {
  /**
   * Where to navigate after a successful store creation.
   *
   * String-only — CreateStoreForm is a Client Component and cannot receive
   * functions from Server Components. Use the literal `{storeId}` token to
   * embed the created store id; the client form resolves it after the POST
   * returns the new store row.
   *
   * Defaults to "/workspace".
   */
  nextPath?: string;
};

export function CreateStoreForm({ nextPath = "/workspace" }: CreateStoreFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setNameError("Location name is required.");
      return;
    }

    setPending(true);
    try {
      const res = await fetch("/api/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          ...(code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { store?: { id?: string }; error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not create location.");
        return;
      }
      const storeId = data.store?.id ?? "";
      const target = nextPath.includes("{storeId}")
        ? nextPath.replaceAll("{storeId}", encodeURIComponent(storeId))
        : nextPath;
      router.replace(target);
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto w-full max-w-md space-y-5" noValidate>
      <AuthTextField
        id="store-name"
        label="Location name"
        name="store-name"
        autoComplete="organization"
        autoFocus
        required
        value={name}
        disabled={pending}
        placeholder="e.g. Downtown Store"
        error={nameError}
        onChange={(value) => {
          setName(value);
          setNameError(null);
          setError(null);
        }}
        onBlur={() => {
          if (!name.trim()) setNameError("Location name is required.");
        }}
      />
      <AuthTextField
        id="store-code"
        label={
          <>
            Code <span className="font-normal text-[#6B7F8F]">(optional)</span>
          </>
        }
        name="store-code"
        autoCapitalize="characters"
        value={code}
        disabled={pending}
        placeholder="NBO-01"
        hint="A short code helps identify this location in lists and reports."
        onChange={(value) => {
          setCode(value);
          setError(null);
        }}
      />
      {error ? (
        <p className="text-sm text-[#fb7185]" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={AUTH_SUBMIT_BUTTON}>
        {pending ? "Creating…" : "Create location & continue"}
        {!pending ? (
          <span aria-hidden className="ml-1">
            →
          </span>
        ) : null}
      </button>
      <p className="text-xs leading-5 text-[#6B7F8F]">
        We&apos;ll add a main stock area so you can start tracking inventory right
        away.
      </p>
    </form>
  );
}
