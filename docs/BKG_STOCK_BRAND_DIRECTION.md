# BKG Stock — Brand Direction (Feature 5 · Phase 1)

**Status:** Directional proposal — not implemented.  
**Depends on:** `docs/UI_UX_BASELINE.md`

---

## 1. Product identity

**BKG Stock** is multi-shop inventory and commerce software for operators who move, count, buy, and sell physical goods.

It is not a marketing analytics suite, not a consumer shopping app, and not a generic “AI dashboard.”

**Positioning statement (proposed):**

> BKG Stock is the operational system of record for stock across stores and warehouses — precise enough for inventory truth, clear enough for everyday staff.

Existing tagline **“Inventory intelligence”** can remain if interpreted as *operational clarity*, not ML hype. Alternative taglines for testing (do not ship all):

- “Stock you can trust.”  
- “Every item accounted for.” (already on auth hero — strong)  
- “Multi-shop inventory, under control.”

---

## 2. Brand attributes (recommended set)

Prioritized combination:

| Attribute | Weight | Why |
|-----------|--------|-----|
| **Operational** | Primary | Core job is warehouse/store work |
| **Precise** | Primary | Quantities, reservations, openings matter |
| **Trustworthy** | Primary | Wrong stock = real money loss |
| **Confident** | Secondary | Calm authority, not playful |
| **Modern** | Secondary | Contemporary type/layout without trend-chasing |
| **Approachable** | Secondary | Operators are not always “enterprise IT” |
| **Efficient** | Secondary | Density and short paths |

**Deprioritize:** flashy, experimental, gamified, hyper-colorful, luxury-consumer, cold-steel “cyber” aesthetics.

---

## 3. What BKG Stock should feel like

- A well-run warehouse office: **orderly, legible, slightly warm**.  
- Software that respects attention during receiving and fulfillment.  
- A product a business owner can demo to a manager without apologizing for “template UI.”

**Emotional target:** quiet confidence.

---

## 4. What BKG Stock should explicitly avoid feeling like

- Generic shadcn/Tailwind admin kits (purple primary, soft gray cards, sparklines everywhere).  
- Consumer fintech gradients and glassmorphism overload.  
- Neon cyberpunk dark mode.  
- Newspaper/broadsheet gimmicks or “editorial” serif overload.  
- Toy inventory apps with cartoon mascots.  
- Empty-state illustration farms.  
- KPI carnivals on Overview.

---

## 5. Visual personality

### Color philosophy

**Warm charcoal + cinnamon.**

- Neutrals stay slightly warm (aligned with existing `hsl(20 …)` dark tokens and dust grey).  
- **Cinnamon `#c46a4a`** is the signature — already in `BRAND.colors` and auth. Protect it.  
- Semantic colors are desaturated tools, not a rainbow brand system.  
- Large surfaces stay neutral; color appears in CTAs, brand mark, and status.

### Typography philosophy

- **Plus Jakarta Sans** — geometric but human; already loaded.  
- Tight titles, calm body, tabular numbers for money/qty.  
- No display serif in the workspace. Auth may keep strong sans display lines.

### Imagery philosophy

- Prefer **real operational context** later (warehouse aisle, packing bench) over abstract 3D blobs.  
- Until assets exist: CSS atmosphere on auth only (current grid + wash is acceptable).  
- Workspace: no hero imagery.

### Iconography philosophy

- Sparse, functional, monochrome.  
- Brand mark may evolve from package glyph → custom monogram (“BKG” or abstract crate) **without** abandoning cinnamon block.  
- Never decorate tables with icon spam.

### Shape & material

- Workspace: sharp, bordered, matte.  
- Auth: slightly softer corners and light glow — the “brand handshake.”  
- Avoid heavy shadows and frosted panels in ops UI.

---

## 6. Tone of voice

| Quality | Practice |
|---------|----------|
| Concise | Prefer “Receive into Main” over “Please proceed to receive inventory items into the selected warehouse facility” |
| Professional | No slang; no exclamation spam |
| Clear | Name the object: PO, SKU, warehouse |
| Operational | State stock effects |
| Human | “Could not receive — opening stock required for this warehouse and SKU.” |
| Non-technical | Avoid leaking Prisma/HTTP jargon to operators |

### UX writing principles

1. **Consequence over failure code.** Explain whether inventory or documents changed.  
2. **Same words for same things.** Store / warehouse / SKU / supplier / customer — do not alternate “shop” vs “store” in chrome.  
3. **Buttons are verbs; helpers are sentences.**  
4. **Destructive actions name the irreversible outcome.** e.g. “Cancel PO — remaining unordered qty will not be received.”  
5. **Empty states teach the next step.** One sentence + one action.

### Terminology baseline (keep)

| Term | Use |
|------|-----|
| Store | Active business unit / workspace |
| Warehouse | Location under a store |
| Opening stock | First balance before receive/adjust |
| Receive | Inbound stock (PO or ad-hoc) |
| Confirm (sales) | Reserve stock |
| Fulfill | Deduct reserved / complete sale |
| Order (purchasing) | Send PO; no stock change |

---

## 7. Brand system artifacts to introduce later

| Artifact | Priority | Notes |
|----------|----------|-------|
| Favicon / app icon | P0 | Missing today |
| Wordmark SVG | P1 | Text treatment is fine interim |
| Monochrome mark for dark UI | P1 | |
| Optional light mark | P3 | |
| Open Graph image | P2 | Demo/share professionalism |
| Motion logo | P3 | Avoid |

---

## 8. Brand expression by surface

| Surface | Expression |
|---------|------------|
| Login / register | Full brand: mark, tagline optional, hero line, cinnamon CTA |
| Store select | Brand present; warm selectable rows |
| Workspace sidebar | Compact mark + wordmark; cinnamon icon tile |
| Workspace pages | Brand quiet; status + data speak |
| Emails / docs (future) | Same cinnamon + Plus Jakarta |

---

## 9. Distinctiveness thesis

BKG Stock becomes recognizable by the **combination** of:

1. Warm dark neutrals (not cool GitHub gray),  
2. Cinnamon primary (not blue/indigo/violet),  
3. Sharp table-first density (not card dashboards),  
4. Confident operational copy (“Every item accounted for”).

That combination is already partially present. Feature 5 should **amplify and systematize** it — not replace it with a trend palette.

---

*Execute visually via `BKG_STOCK_DESIGN_SYSTEM.md` and staged work in `UI_UX_ROADMAP.md`.*
