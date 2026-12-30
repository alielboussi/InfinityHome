# Local Firebase emulator (Phase 2.7.4)

Synthetic demo project **`demo-ih-273-release`**. Not production. Do not deploy `emulator/firestore.rules`.

## Start the portal against emulators

```bash
npm run start:emulator
```

Expect:

- Banner: **TEST ENVIRONMENT — LOCAL DATA ONLY**
- Firestore `127.0.0.1:18088`
- Auth `127.0.0.1:19099`
- Storage `127.0.0.1:19199`
- No production `REACT_APP_FIREBASE_*`, API, WhatsApp, SMTP, or Zebra

`start:emulator` does **not** write `.env.development.local` or `.env.local`. Demo Firebase keys are injected only into the CRA child process. Ordinary `npm start` continues to use developer env files and must not inherit leftover emulator hosts.

`npm start` without emulator still uses `.env.local` (live data) and shows **WARNING — LOCALHOST IS USING LIVE PRODUCTION DATA**.

```bash
npm run seed:emulator
```

Refuses unless Auth/Firestore/Storage emulators and `demo-ih-273-release` are verified. Synthetic locations, UOMs, products, and stock only.

## Adapter tests

```bash
npm run test:emulator-adapters
```

## Production builds

`REACT_APP_FIREBASE_EMULATOR=1` is rejected on Vercel/production (`scripts/checkEnv.js`). Normal `npm start` / `npm run build` do not enable emulator mode.

## Rules limitation (emulator sketch)

Firestore grants access if **any** matching `allow` is true. Protected collections are excluded from the catch-all.

Nested `packaging` map equality is **not** used: rules evaluation errors on lists, which denies legitimate updates. Emulator rules only require that existing v2 packaging **keep `version >= 2`**. Exact packaging payloads stay an **API merge** concern (`mergeAssemblyMetadataPreservingStoreroomPackaging`). Direct client SDK writes can still change packaging contents if they leave `version >= 2`. Inventory/history writes require Auth custom claim `ihRole` of `owner`, `receiver`, `corrector`, or `production`. A signed-in user without those claims is not an inventory manager. `warehouse_stock_operations` and `warehouse_packaging_history` are create+read only (immutable after write). `emulator_tx_denied` is test-only and always denies writes.
