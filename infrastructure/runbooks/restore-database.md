# Restore the database

Restoring replaces data, so the owner approves before the app is switched to a restored copy.

1. Pick the backup: `ls -l infrastructure/backups/` (or fetch it from the off-server copy).
2. Restore it into a **new** database next to the live one:
   `./restore.sh backups/redbelt-YYYYMMDD-HHMMSS.dump redbelt_restore_YYYYMMDD`
   The script refuses to write over the live database `redbelt` and prints student and ledger checks
   (debits minus credits must be 0).
3. Compare with what is expected (numbers of students, last invoices, trial balance).
4. **With the owner's approval**, switch the app to it:
   - `docker compose stop web api`
   - Take one more backup of the current live database: `./backup.sh`
   - Rename the databases (as the owner role):
     `docker compose exec db psql -U postgres -c "ALTER DATABASE redbelt RENAME TO redbelt_old_YYYYMMDD"`
     `docker compose exec db psql -U postgres -c "ALTER DATABASE redbelt_restore_YYYYMMDD RENAME TO redbelt"`
   - `docker compose up -d`, sign in, check.
5. Keep `redbelt_old_…` until the owner agrees it can go. Record what happened in docs/RELEASE-LOG.md.

Time it every quarter on a test copy and note the duration against the 4-hour target
(docs/DISASTER-RECOVERY.md).
