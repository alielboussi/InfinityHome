# Python label worker update (do not install until release approval)

This package is the Label Manager fail-closed worker. It refuses generic ZPL when a job has `assigned_template_id` and `items[].zpl` is empty. Legacy jobs without an assignment still use the original builders.

## Backup

1. Stop the Windows worker service / scheduled task / running `worker.py` window.
2. Copy the live folder, typically `C:\label-worker` or the folder that contains `worker.py` and `.env`:

```
copy worker.py worker.py.bak-YYYYMMDD
```

Keep `.env` unchanged. Do not overwrite printer serial, Weblink, or `PRINTER_NAME`.

## Install (after approval only)

1. Replace `worker.py` with the file in this folder.
2. Leave `.env` as-is (`LABEL_WIDTH_MM=80`, `LABEL_HEIGHT_MM=68`, `LABEL_GAP_MM=3` unless production already differs).
3. Start the worker the same way it runs today (python / pyinstaller exe).

## Rollback

1. Stop the worker.
2. Restore `worker.py.bak-YYYYMMDD` over `worker.py`.
3. Start the previous worker.

## Verify without printing

Jobs with `payload.assigned_template_id` and empty `items[].zpl` must fail the job with an error containing `refusing generic substitute`. Jobs without `assigned_template_id` must still print via `build_zebra_zpl_label` / price / TSPL as before.
