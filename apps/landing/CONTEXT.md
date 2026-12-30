# Gloss Landing — Context Moved

The single source of truth for the entire Gloss monorepo (`apps/extension`, `apps/web`, `apps/landing`, and `packages/core`) — including product vision, API flow map, security & encryption architecture, and the phase-wise master plan — now lives at the repository root:

- [`../../CONTEXT.md`](../../CONTEXT.md)

## Quick Commands (from repo root)

```bash
npm run dev:landing
npm run build:landing
```

## Notes
- Vercel project config is preserved at `.vercel/project.json` (configure Vercel **Root Directory** to `apps/landing`).
- Keep marketing copy, privacy disclosures, and API credits aligned with root `PRIVACY.md` and `../../CONTEXT.md`.
