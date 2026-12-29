# LimeLog

Strength tracker in TypeScript. It shares one Supabase project with StudyDesk and Nexus Command Center (NCC), has real users, and old versions stay installed from F-Droid.

- PRs go into `develop`. Merges, `main` and tags are the owner's call.
- LimeLog is the only writer of `workout_sessions`, `workout_sets`, `exercise_prs` and `body_metrics`. Local data wins: it pushes through the outbox, and `src/lib/nexusRecovery.ts` only pulls rows missing on the device, skipping ids in `wt_session_tombstones`.
- Migrations only add columns and tables, ship RLS with every new table, and need the owner's OK before they're applied: put the SQL file in the PR.
- Health Connect goes through `@devmaxime/capacitor-health-connect`, patched in `patches/`.
- Android build: `cd android && ./gradlew-quiet assembleDebug`.
- Work is tracked in this repo's issues. File bugs and follow-ups as you find them and put `Closes #N` in the PR. Security, ops and business go in the private `Limekana/limecore`, never here.
