# Vendored oppi

`oppi.ts` and `LICENSE` in this directory are copied verbatim from
[huggingface/oppi](https://github.com/huggingface/oppi), licensed under the Apache
License 2.0 (see `LICENSE`).

- Upstream: https://github.com/huggingface/oppi
- Branch: `main`
- Vendored commit: `69a0e3b0dcd5b521eecf9d95e16544714b25b4e1` (v0.1.0)
- Files: `extension/oppi.ts` → `oppi.ts`, `LICENSE` → `LICENSE`

Do not edit `oppi.ts` here: keep it byte-identical to upstream so syncing stays a
plain copy. Local integration lives in `../../index.ts` and `../../sections.ts`.

## Sync

```bash
node scripts/sync-oppi.mjs          # pull the latest main into vendor/oppi/
node scripts/sync-oppi.mjs --check  # exit 1 when upstream has a newer commit
```

The script resolves the latest `main` commit with `git ls-remote`, downloads the
files from `raw.githubusercontent.com`, rewrites them when they differ, and records
the commit in `UPSTREAM.json`.
