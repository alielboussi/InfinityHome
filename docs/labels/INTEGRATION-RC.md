# Integration worktree — Label Manager on production tip

**Folder:** `C:\Projects\IH-label-rc`  
**Base SHA:** `49a396d183cd6e98f9ebc5ca2ca1b0a58fa31f64` (`origin/Infinity-Home`)  
**Merge-base with local preview HEAD `f51646e3`:** `f51646e3` after unshallow.  
**No commits, pushes, or merges performed.**

## Why local `git merge-base` failed

This checkout is a **worktree** of `C:\Projects\Infinity Home\.git`, which was **shallow**. `.git/shallow` listed only `49a396d1`, so Git **grafted away its parents**. The commit object still records:

- `parent 7950f71d`
- `parent 4b53d7a4`

`git rev-parse --is-shallow-repository` was `true`. After `git fetch --unshallow origin`, the repo is full, merge-base is `f51646e3`, and production is **14 commits ahead, 0 behind**. `--allow-unrelated-histories` was not used. Local `preview/label-manager-local` work was not reset.

## Overlapping files (reviewed individually)

| File | Decision |
|------|----------|
| `src/AppChrome.js` | Kept all 14-commit chrome; added Label settings nav + title |
| `server/lib/storeroomLabelPrint.js` | Kept production parent-name / group lookup; added assigned routing, mock, empty-ZPL fail, `assigned_template_id` |
| `server/lib/dejavuSansFontPath.js` | Production 14 `__dirname` candidate **plus** Vercel `import.meta` catch |
| `src/services/warehouseProductionApi.js` | Added Label Settings API exports only (no emulator headers) |

## Tests (RC worktree)

- `bundleWarehouseMobileApi.js` → `warehouse-mobile.vercel.cjs` 2 560 427 bytes
- verifyLabelPrintRegistry / Destinations / TemplateContract / warehouse production print / handler load: **PASS**
- `npm run build` (dummy Firebase, checkEnv intact): **PASS** (eslint hook warnings in designer)

## Remaining emulator tests (local emu-api, mock transport)

- Seed `orders_app=allow` on `emu@test.local`
- Sales storage HTTP `print:true`: **200**, assigned mock, ZPL 810 bytes, decoded sample SKU
- Seed `warehouse_storage_sends/emu-storage-send-1`; reprint: **200**
- Import Classic JSON under new id: **200** draft `6a2e8e55-…` inactive
- Worker assigned empty ZPL: **FAIL_CLOSED**; unassigned: **LEGACY_GENERIC**

## Worker package (not installed)

`C:\Projects\IH-label-rc\label-worker-update\` (`worker.py` + `INSTALL.md` backup/install/rollback)

## Remaining blockers

- No physical print / production Firebase / Weblink live proof
- Worker not installed on the print PC
- Do not merge this worktree until owner approval
- Dummy Firebase must not be deployed
- Browser file-picker Import not used (API import proven)

Stop for release approval.
