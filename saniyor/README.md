# Saniyor

Saniyor is BaryoVPN's professional multi-item code audit and safe-repair bot. It runs locally against the project so source code and VPN credentials never leave the workspace.

## Modes

- `npm run saniyor:audit` — scan TypeScript, tests, release metadata, runtime intervals, layout risks, and maintenance markers.
- `npm run saniyor:fix-safe` — create a complete Snapshot, apply only high-confidence metadata repairs, then run verification again.
- `npm run saniyor:verify` — run TypeScript, tests, and source checks.
- `npm run saniyor:snapshot` — create a manual rollback point.
- `npm run saniyor:rollback -- <snapshot-id>` — restore a named Snapshot.
- `npm run saniyor:daemon` — run quietly in the background every 30 minutes. Use `--once` for one cycle.

## Safety model

Saniyor is intentionally autonomous but bounded:

1. It never deletes source data.
2. It never reads or changes secrets, credentials, VPN profiles, databases, or network behavior.
3. It creates a full Snapshot before an automatic repair.
4. It only auto-fixes high-confidence release metadata drift.
5. It reports all other findings for review instead of guessing.
6. It reruns validation after repairs; a failed validation leaves the Snapshot available for rollback.
7. Every cycle writes a JSON report under `.saniyor/reports/`.

The daemon is quiet, but not hidden: it can be stopped with `SIGINT`/`SIGTERM`, and every action is auditable.
