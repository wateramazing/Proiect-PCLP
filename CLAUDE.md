# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

MiniMall Reduceri: discounts from mall stores in one place. Express 5 REST API, SQLite, and a vanilla JS frontend with no build step. `SPEC.md` (Romanian) is the product spec, including what is explicitly out of scope (checkout, scraping live on user requests, ads).

## Commands

Run from the repo root: the DB, snapshot and Burger King data paths resolve against the current directory.

```sh
npm install
cp .env.example .env   # JWT_SECRET is required; the server refuses to start without it
npm run seed           # categories, stores and demo data (--refresh refetches DummyJSON: node src/seed.js --refresh)
npm run sync           # replaces demo rows with real store data (network); needs a seeded DB. Store slugs limit it: node src/sync.js douglas dm
npm run migrate        # removes dropped stores from an existing DB (writes a backup first)
npm start              # http://localhost:3000
```

Node 22.13+ is needed for the built-in `node:sqlite`.

There is no linter. `npm test` runs `node --test` on `tests/` (multi-category filtering, sync classification/price/link helpers). `.github/workflows/teste.yml` is still empty, and the spec requires validation and auth route tests run by GitHub Actions.

## Architecture

- **Server** (`src/server.js`): mounts `/api/auth`, `/api/favorites`, `/api/cart`, then the catalog at `/api`, then serves `public/`. It exports `app` and only listens when run directly. `initDb()` runs on import, so set `DB_PATH` before requiring it. The server does not seed by itself.
- **Database** (`src/db.js`): the schema is `CREATE TABLE IF NOT EXISTS` plus manual `ALTER TABLE` checks in `migrateSchema`. A column added to an existing table needs a migration there. `products.external_id` is added separately, by `ensureSyncColumns` in `src/sync.js`.
- **Two item kinds:** category `type` is `products` or `food`, stored in `products` and `food_offers`. Store pages, filters and favorites branch on it (`item_type` is `product` or `food_offer`). The cart API handles products only, although its table allows both.
- **Filtering and sorting happen in SQL** (`src/routes/catalog.js`, `GET /api/stores/:slug/items`), driven by query parameters. The response also carries the available filter values.
- **Auth** (`src/middleware/auth.js`): hand-written HS256 JWT, read from a `Bearer` header or the `minimall_token` cookie. Passwords use scrypt. Logout revocation is in memory and is lost on restart.
- **Frontend** (`public/js/`): ES modules with hash routing in `app.js`, which builds the `ctx` object passed to page renderers (`store.js` for the store page, `pages.js` for account, favorites and cart). All HTTP calls go through `api.js`. HTML is built from strings, so pass dynamic values through `escapeHtml`.

## Data pipeline

- `seed.js` builds demo products from `date/dummyjson_snapshot.json` and hardcodes the food offers. It does not load `.env`, so a custom `DB_PATH` must be set in the shell.
- `sync.js` has one fetcher per store, each isolated in its own `try` in `main()`, and saves with `is_demo = 0`. Burger King reads offers and images from its public Sanity CMS and prices from the RBI gateway (Bucharest restaurants).
- Sync **deletes** rows missing from the latest fetch, which cascades to users' favorites and cart entries. KFC or Burger King with zero results deletes all of that store's offers.
- Running `seed` after `sync` puts demo rows back into synced stores.

`date/` ("data" in Romanian) holds the snapshot and the local database.

## Conventions

User-facing text and API error messages are in Romanian with diacritics; code comments and commit messages are mostly without them. Commits reference the ticket (`Fixes #8`).
