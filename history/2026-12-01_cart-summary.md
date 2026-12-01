# The Knuspr cart card disappeared with the five-destination merge

**Date:** 2026-12-01

## Problem

Adding items with `+` still worked, but there was nothing on screen showing the
cart afterwards. The last cart view was the sticky bottom card on the old
`inventory` page (total, line count, "Open" link, expandable line list with
price deltas). It went away in two steps, neither of them a bug in the code
that replaced it:

- `95c6da75` (2026-11-16, "put the one-flow app behind five destinations")
  replaced the router, and `/inventory` became a redirect to `/groceries`.
- `e0fae28e` deleted `pages/Inventory.tsx`, card included.

The page was already unrouted when it was deleted, so build and tests were green
either way, and `grep -rn api/cart src/frontend` returned nothing afterwards:
the endpoint stayed registered (`src/api/app.ts`) but nothing read it.

## Solution

The cart came back as one summary in the shell, not as a page:

- `src/frontend/lib/cart.ts` — wire types plus the pure decisions:
  `cartSummary`, `priceDelta` (cents, dropped when it rounds to zero) and
  `cartStateCopy` for the four non-happy paths.
- `src/frontend/lib/cart-store.tsx` — the single `GET /api/cart` read, shared
  through context so the desktop and mobile triggers cannot disagree or fetch
  twice. Reads on mount and after `bot-run-complete`; never polls.
- `src/frontend/components/CartSummary.tsx` — the trigger in both placements
  (a block above the user row in the desktop sidebar, an icon-with-badge when
  the sidebar is collapsed, and a mobile tab slot) and the shared line list.
- `src/frontend/App.tsx` — mounts the cart provider and both triggers, shrinks
  the mobile bar to Overview / Groceries / Ask / Activity / Cart, and moves
  Settings into the avatar menu on a phone. Desktop keeps Settings in the
  sidebar.

Two details worth keeping:

- **The sheet is portalled.** The sidebar (`drawer-side`) uses a transform and
  the mobile bar uses `backdrop-blur`; both create a containing block, so a
  fixed `Sheet` mounted inside them was centred on the 288 px sidebar (measured
  `x: -128.5`). `solid-js/web`'s `<Portal>` puts it on `body`.
- **`{ cart: null }` is not an empty cart.** `GET /api/cart` answers null for a
  missing account, a missing session key and a failed upstream check. The
  location store supplies "not connected", a failed request supplies "try
  again", and only a cart object with no lines is called empty.

Knuspr only: EDEKA list lines are a different basket and never enter the
summary. The card is not a checkout — its action opens knuspr.de.

## Files changed

- `src/frontend/lib/cart.ts` (new)
- `src/frontend/lib/cart-store.tsx` (new)
- `src/frontend/components/CartSummary.tsx` (new)
- `src/frontend/App.tsx`
- `src/frontend/lib/__tests__/cart.test.ts` (new, 12 cases)
- `src/frontend/AGENTS.md`, `AGENTS.md`
- `package.json` (typecheck scope now includes the cart files)

## Verification

- `npm test` — 44 files, 542 tests pass.
- `npm run lint`, `npm run build`, `npm run typecheck` — clean.
- Rendered against a throwaway mock API on the Vite dev server and checked at
  1440×900 and 390×844: populated cart, collapsed sidebar, the not-connected
  copy, and the out-of-reach copy. The sheet was centred after the portal fix.

## Known limits

- The cart read hits Knuspr's check-cart once per shell mount and once per run
  or sheet opening. It is not cached across reloads.
- Lines cannot be removed or re-quantified from the card; that stays on
  knuspr.de.
- `GET /api/cart` still cannot distinguish "empty" from "upstream failed" on its
  own; the UI works around it with the location store and request outcome.
