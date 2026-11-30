# G23 — Product Owner Decision Brief

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Audience** | Product Owner |
| **Status** | DECISIONS FINAL — implemented in G23 code |
| **Companion** | `06-…-audit.md`, `07-…-specification.md`, `09-…-completion-report.md` |

---

## Approved decisions (FINAL)

### D-G23-1 — Identical content in a new batch → **WARN + ALLOW**

Implemented: new `submissionKey` creates a new batch even when fingerprint matches; response may include `duplicateContentWarning` with prior batch id + timestamp (same store only). Does not block.

### D-G23-2 — Partial completion → **Remain PARTIAL**

Implemented: batch stays `PARTIAL` while any `PENDING` / `FAILED_RETRYABLE` remains. Becomes `COMPLETED` only when every row is terminal (`POSTED` | `INVALID` | `FAILED_BUSINESS`). No dismiss workflow in this release; business failures are terminal for the batch.

### D-G23-3 — G1 already-open row → **Explicit business failure**

Implemented: row → `FAILED_BUSINESS` with `OPENING_ALREADY_SET` and actionable message. G1 index + post-lock assert unchanged.

### D-G23-4 — Durable batch at commit with submission key

Implemented: client generates `submissionKey` before first commit and retains it across retries; server maps `(storeId, submissionKey)` → batch; fingerprint conflict on key reuse with different payload; server `batchId` used for resume/GET.

### D-G23-5 — Unfinished payload retention → **30 days**

Implemented: `payloadExpiresAt = createdAt + 30 days`. Lazy expiry on access purges `canonicalPayloadJson`, sets `EXPIRED`, retains posted-row evidence and movements. No automated deletion job (none existed in repo).

---

## Approval checklist (closed)

- [x] Decision 1: B (warn + allow)  
- [x] Decision 2: A (remain PARTIAL until terminal)  
- [x] Decision 3: A (explicit business failure)  
- [x] Decision 4: B (create at commit + submission key)  
- [x] Decision 5: A (30 days unfinished payload)

**Next PO gate:** authorize applying migration `20261108180000_g23_inventory_import_batches` to each environment, then re-run Postgres G23 tests.
