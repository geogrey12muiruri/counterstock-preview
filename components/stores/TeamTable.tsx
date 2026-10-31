"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  BTN_DANGER,
  BTN_GHOST,
  BTN_PRIMARY,
  CREATE_STRIP,
  DATA_ROW_ACTIONS,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

type Member = {
  userId: string;
  name: string;
  email: string;
  userRole: string;
  memberRole: string;
};

type TeamTableProps = {
  storeId: string;
  initialMembers: Member[];
  canManage: boolean;
  currentUserId: string;
};

export function TeamTable({
  storeId,
  initialMembers,
  canManage,
  currentUserId,
}: TeamTableProps) {
  const router = useRouter();
  const [showAssign, setShowAssign] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRole, setEditRole] = useState<"owner" | "operator">("operator");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removeTargetId, setRemoveTargetId] = useState<string | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  function clearFeedback() {
    setError(null);
    setMessage(null);
  }

  async function onAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch(`/api/stores/${storeId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          memberRole: "operator",
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not add member.");
        return;
      }
      setMessage("Operator added. They can sign in and enter this store.");
      setEmail("");
      setShowAssign(false);
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function onSaveRole(userId: string) {
    clearFeedback();
    setBusyId(userId);
    try {
      const res = await fetch(`/api/stores/${storeId}/members/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberRole: editRole }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update member role.");
        return;
      }
      setMessage("Member role updated.");
      setEditingId(null);
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function onRemove(userId: string) {
    clearFeedback();
    setConfirmFailure(null);
    setBusyId(userId);
    try {
      const res = await fetch(`/api/stores/${storeId}/members/${userId}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setConfirmFailure(data.error ?? "Could not remove member.");
        return;
      }
      setMessage("Member removed.");
      setRemoveTargetId(null);
      setConfirmFailure(null);
      if (editingId === userId) setEditingId(null);
      router.refresh();
    } catch {
      setConfirmFailure("Network error. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  const editingMember = initialMembers.find((m) => m.userId === editingId);

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Team"
          description="Operators must register first, then an admin adds them here. Use Edit to fix the wrong role; the last owner cannot be removed or demoted."
          actions={
            canManage ? (
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={() => {
                  setShowAssign((v) => !v);
                  setEditingId(null);
                  clearFeedback();
                }}
              >
                {showAssign ? "Cancel" : "Add operator"}
              </button>
            ) : undefined
          }
        />
      }
    >
      {message ? (
        <FlashMessage tone="success" className="mb-4">
          {message}
        </FlashMessage>
      ) : null}
      {error ? (
        <FlashMessage tone="danger" className="mb-4">
          {error}
        </FlashMessage>
      ) : null}

      <div className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}>
        <table className={DATA_TABLE}>
          <thead>
            <tr>
              <th className={DATA_TH}>Name</th>
              <th className={DATA_TH}>Email</th>
              <th className={DATA_TH}>Member role</th>
              <th className={DATA_TH}>Account role</th>
              <th className={`${DATA_TH} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {initialMembers.map((m) => (
              <tr key={m.userId}>
                <td className={DATA_TD}>{m.name}</td>
                <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>{m.email}</td>
                <td className={DATA_TD}><StatusBadge status={m.memberRole} /></td>
                <td className={DATA_TD}><StatusBadge status={m.userRole} /></td>
                <td className={DATA_TD}>
                  {canManage && m.userId !== currentUserId ? (
                    <div className={DATA_ROW_ACTIONS}>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          setShowAssign(false);
                          setEditingId(m.userId);
                          setEditRole(
                            m.memberRole === "owner" ? "owner" : "operator",
                          );
                          clearFeedback();
                        }}
                        className={BTN_GHOST}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          setConfirmFailure(null);
                          setRemoveTargetId(m.userId);
                        }}
                        className={BTN_DANGER}
                      >
                        {busyId === m.userId ? "…" : "Remove"}
                      </button>
                    </div>
                  ) : (
                    <span className={`${DATA_TD_MUTED} block text-right`}>
                      {m.userId === currentUserId ? "You" : "—"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {initialMembers.length === 0 ? (
              <tr>
                <td colSpan={5} className={DATA_TD}>
                  {canManage ? (
                    <EmptyState
                      title="No members yet"
                      description="Operators must register first, then add them here."
                    />
                  ) : (
                    <EmptyState title="No members yet" />
                  )}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {canManage && showAssign ? (
        <form onSubmit={onAssign} className={CREATE_STRIP}>
          <p className="mb-4 text-sm font-medium text-foreground">
            Assign operator
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor="team-email" className={FIELD_LABEL}>
                Email
              </label>
              <input
                id="team-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@example.com"
                disabled={pending}
                className={FIELD_INPUT}
              />
            </div>
            <button type="submit" disabled={pending} className={BTN_PRIMARY}>
              {pending ? "Adding…" : "Add operator"}
            </button>
          </div>
        </form>
      ) : null}

      {canManage && editingMember ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSaveRole(editingMember.userId);
          }}
          className={CREATE_STRIP}
        >
          <p className="mb-4 text-sm font-medium text-foreground">
            Edit role — {editingMember.name}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor="team-role" className={FIELD_LABEL}>
                Member role
              </label>
              <select
                id="team-role"
                value={editRole}
                onChange={(e) =>
                  setEditRole(e.target.value as "owner" | "operator")
                }
                disabled={busyId !== null}
                className={FIELD_INPUT}
              >
                <option value="operator">operator</option>
                <option value="owner">owner</option>
              </select>
            </div>
            <button
              type="button"
              className={BTN_GHOST}
              disabled={busyId !== null}
              onClick={() => setEditingId(null)}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId !== null}
              className={BTN_PRIMARY}
            >
              {busyId === editingMember.userId ? "Saving…" : "Save role"}
            </button>
          </div>
        </form>
      ) : null}

      {removeTargetId ? (
        <ConfirmDialog
          open
          title="Remove this member?"
          description="This will remove their access to this store. They can be added again later if they still have an account."
          confirmLabel="Remove"
          cancelLabel="Back"
          destructive
          pending={busyId === removeTargetId}
          failure={confirmFailure}
          onCancel={() => {
            if (busyId) return;
            setRemoveTargetId(null);
            setConfirmFailure(null);
          }}
          onConfirm={() => void onRemove(removeTargetId)}
        />
      ) : null}
    </PageScaffold>
  );
}