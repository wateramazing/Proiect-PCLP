# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

MiniMall Reduceri: discounts from mall stores in one place. Express 5 REST API, SQLite, and a vanilla JS frontend with no build step. `SPEC.md` (Romanian) is the product spec, including what is explicitly out of scope (checkout, scraping live on user requests, ads).

## Commands

Run from the repo root: the DB, snapshot and Burger King data paths resolve against the current directory.

```sh
npm install
cp .env.example .env   # JWT_SECRET is required; the server refuses to start without it
npm run seed           # categories, stores and demo data (--refresh refetches DummyJSON: node src/seed.js --refresh)
npm run sync           # daily refresh with real store data (network); adds missing stores itself, no seed needed. Store slugs limit it: node src/sync.js douglas dm
npm run migrate        # removes dropped stores from an existing DB (writes a backup first)
npm start              # http://localhost:3000
```

Node 22.13+ is needed for the built-in `node:sqlite`.

There is no linter. `npm test` runs `node --test` on `tests/`: filtering, the API (search, paging, auth, cart, expired offers) against a temporary database, the filter link helpers, and sync parsing/saving. `.github/workflows/teste.yml` runs it on every push and pull request.

## Architecture

- **Server** (`src/server.js`): mounts `/api/auth`, `/api/favorites`, `/api/cart`, then the catalog at `/api`, then serves `public/`. It exports `app` and only listens when run directly. `initDb()` runs on import, so set `DB_PATH` before requiring it. The server does not seed by itself.
- **Database** (`src/db.js`): the schema is `CREATE TABLE IF NOT EXISTS` plus manual `ALTER TABLE` checks in `migrateSchema`. A column added to an existing table needs a migration there. `products.external_id` is added separately, by `ensureSyncColumns` in `src/sync.js`. `initDb` also registers the SQL function `fold` (`src/text.js`), which strips diacritics for search and name sorting.
- **Two item kinds:** category `type` is `products` or `food`, stored in `products` and `food_offers`. Store pages, filters and favorites branch on it (`item_type` is `product` or `food_offer`). The cart API handles products only, although its table allows both.
- **Filtering and sorting happen in SQL** (`src/routes/catalog.js`), driven by query parameters. `listProducts` serves both `GET /api/stores/:slug/items` and `GET /api/products` (a category or a search across all stores), pages with `page`/`limit` and also returns the available filter values. `GET /api/highlights` feeds the home page. Every catalog query must exclude rows with `expired_at`.
- **Auth** (`src/middleware/auth.js`): hand-written HS256 JWT, read from a `Bearer` header or the `minimall_token` cookie. Passwords use scrypt. Changing the password bumps `users.token_version`, which invalidates older tokens. Logout revocation and the failed-login limit are in memory and are lost on restart.
- **Deploy** (`render.yaml`): Render free tier with no persistent disk, so the build runs `sync` and accounts are lost on restart. `.github/workflows/actualizare.yml` redeploys daily.
- **Blocked stores** (`src/catalog-snapshot.js`): some stores refuse Render's requests. With `CATALOG_PUBLISH=1`, `sync` force-pushes a JSON snapshot to the `date-catalog` tag (a tag, so GitHub shows no "recent pushes" banner); the Render build imports it for stores left empty (whatever their age). The user runs it by hand with `actualizeaza.bat`; there is no scheduled task.
- **Email flows** (`src/routes/auth.js`, `src/mail.js`): registration creates a user with `email_verified = 0` and no session; `verify-email` needs the emailed token and the password. Registering again replaces an unverified account. Reset links also verify the address. Tokens live in `email_tokens` as SHA-256 hashes. `forgot-password` and `resend-verification` must answer the same whether or not the account exists. Without `SMTP_HOST` mails are printed to the console; production refuses to start without `APP_URL` (or Render's `RENDER_EXTERNAL_URL`) and SMTP settings. Call `mail.sendMail` through the module object, because tests replace it.
- **Frontend** (`public/js/`): ES modules with hash routing in `app.js`, which builds the `ctx` object passed to page renderers (`store.js` for product listings: a store, a category or search; `pages.js` for account, favorites and cart). All HTTP calls go through `api.js`. Listing filters live in the hash query (`#/magazin/zara?gender=femei&page=2`). HTML is built from strings, so pass dynamic values through `escapeHtml`.

## Data pipeline

- `seed.js` builds demo products from `date/dummyjson_snapshot.json` and hardcodes the food offers. It does not load `.env`, so a custom `DB_PATH` must be set in the shell.
- `sync.js` maps each store slug to a fetcher in `PRODUCT_FETCHERS` / `FOOD_FETCHERS`; `main()` runs them in parallel, isolates failures (old rows stay, exit code 1) and saves with `is_demo = 0`. A new store needs an entry there, one in `STORES` (`src/seed.js`) and a logo named after its slug in `public/images/logos/`; a test checks that the two lists match.
- `old_price` must be a price the store really charged, never the recommended retail price (PRP). Reserved, Cropp, House, Mohito and Douglas use the 30-day minimum; bundles priced against the sum of their items are skipped. Burger King reads offers and images from its public Sanity CMS and prices from the RBI gateway (Bucharest restaurants).
- Rows missing from the latest fetch are not deleted: they get `expired_at`, disappear from the catalog and stay in favorites and cart as "Ofertă expirată". They come back if the store lists them again, and `purgeExpired` deletes them after 90 days unless a user still has them saved. KFC or Burger King with zero results expires all of that store's offers.
- `price_history` gets a row only when a price changes. `new_since` marks products that appeared after a store's first sync.
- Store subcategories are mapped to shared Romanian groups in `src/subcategories.js`; rule order matters, and unmatched products land in `Altele`.
- Running `seed` after `sync` puts demo rows back into synced stores.

`date/` ("data" in Romanian) holds the snapshot and the local database.

## Conventions

User-facing text and API error messages are in Romanian with diacritics; code comments and commit messages are mostly without them. Commits reference the ticket (`Fixes #8`).
