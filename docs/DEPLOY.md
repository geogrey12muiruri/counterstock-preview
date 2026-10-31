# Deploy BKG Stock (demo / production)

## Why not GitHub Pages?

GitHub Pages only hosts **static** files (HTML/CSS/JS). BKG Stock is a **Next.js app** with:

- Server routes (`/api/*`)
- PostgreSQL + Prisma migrations
- JWT cookie sessions

Pages cannot run that stack. Use a **Node host + managed Postgres** instead.

## Recommended demo stack

| Piece | Service | Why |
|-------|---------|-----|
| App | **[Vercel](https://vercel.com)** | Best fit for Next.js; HTTPS URL for your boss |
| Database | **[Neon](https://neon.tech)** | Serverless Postgres; free tier is enough for demos |
| Source | **GitHub** private repo | Vercel deploys on every push to `main` |

**Alternative:** Render Web Service + Render Postgres (also fine; free web services can sleep after idle).

```
GitHub (main)
    → Vercel build (prisma generate + migrate deploy + next build)
    → Neon Postgres (DATABASE_URL)
```

Demo URL shape: `https://bkg-stock-app.vercel.app/login`

---

## One-time setup

### 1. Put the app on GitHub

From the project root (after first commit):

```bash
gh repo create bkg-stock-app --private --source=. --remote=origin --push
```

(Or create the empty repo in GitHub UI, then `git remote add origin …` and `git push -u origin main`.)

### 2. Create Neon database

1. Neon Console → **New project** → name `bkg-stock-demo`
2. Copy the **connection string** (prefer the **pooled** URL for Vercel; Prisma often wants `?sslmode=require`)
3. For Prisma on Neon serverless, use the pooled URL and append if needed:

```text
DATABASE_URL="postgresql://…@….neon.tech/neondb?sslmode=require"
```

If Prisma migrate complains about the pooler, use Neon’s **direct** (non-pooler) URL for `DATABASE_URL` at migrate time, or set:

```text
DATABASE_URL="postgresql://…-pooler….neon.tech/neondb?sslmode=require"
DIRECT_URL="postgresql://….neon.tech/neondb?sslmode=require"   # non-pooler
```

(Only needed if you add `directUrl` to `prisma/schema.prisma`.)

### 3. Deploy on Vercel

1. [vercel.com/new](https://vercel.com/new) → Import the GitHub repo  
2. Framework: **Next.js** (auto)  
3. **Environment variables** (Production):

| Name | Value |
|------|--------|
| `DATABASE_URL` | Neon connection string |
| `JWT_SECRET` | `openssl rand -base64 32` |
| `NEXT_PUBLIC_APP_URL` | Your Vercel URL, e.g. `https://bkg-stock-app.vercel.app` |

4. Deploy. Build command (already in `package.json`):

```bash
prisma generate && prisma migrate deploy && next build
```

5. After first successful deploy, **seed demo data once**:

```bash
# From your laptop, pointing at Neon:
export DATABASE_URL="postgresql://…neon…"
npx prisma db seed
# or: SEED_MODE=explore npx prisma db seed
```

Or use Vercel CLI:

```bash
npx vercel env pull .env.production.local
# ensure DATABASE_URL is set, then:
npx prisma db seed
```

### 4. Smoke the live demo

| Check | URL / action |
|-------|----------------|
| Health | `https://YOUR_APP/api/health` → `database: ok` |
| Login | `/login` → `admin@bkg.local` / `12345678` (after explore seed) |
| Demo path | Demo Store → Inventory → Transfers |

Update `NEXT_PUBLIC_APP_URL` if Vercel assigned a different production domain, then redeploy.

---

## Day-to-day

```bash
git push origin main   # auto-deploys on Vercel
```

Reset demo data (destructive on Neon):

```bash
DATABASE_URL="…" npm run demo:reset:explore
```

---

## Checklist before showing the boss

- [ ] `/api/health` returns `ok`
- [ ] Admin login works
- [ ] Demo Store has 2 warehouses + sample stock (or your imported catalogue)
- [ ] Inventory Opening / Receive / Adjust works
- [ ] Transfer Main → Satellite works
- [ ] `JWT_SECRET` is not the local placeholder
- [ ] Repo is **private** if client data / keys might appear later

---

## Optional later

- Custom domain (`demo.bkg…`)
- Preview deployments per PR
- Separate Neon branch for staging
- Google OAuth (needs production callback URL on the live host)
