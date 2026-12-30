# Infinity Home worktrees (future sessions)

Permanent checkout: **`C:\Projects\Infinity Home`**. Do not add more `C:\Projects\IH-*` folders for routine work.

When isolation is required, use a **temporary** worktree **outside** other projects:

```text
%LOCALAPPDATA%\InfinityHome\Worktrees\<purpose>
```

```bash
git worktree add "%LOCALAPPDATA%\InfinityHome\Worktrees\verify-xyz" HEAD
cd "%LOCALAPPDATA%\InfinityHome\Worktrees\verify-xyz"
npm ci --legacy-peer-deps
```

Rules:

- Independent `node_modules` (never junction to the main checkout).
- Do not copy `.env.local` unless required; prefer emulator mode.
- After verification: `git worktree remove` with the **exact absolute path**.
- Never `git clean -fdx`, `git reset --hard`, or delete other `C:\Projects\*` apps.
