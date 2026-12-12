#!/usr/bin/env bash
# Runs the integrity spike against a throwaway local PostgreSQL 16 cluster and asserts outcomes.
# Usage: database/spikes/run_spike.sh   (requires PostgreSQL 16 server binaries)
set -euo pipefail
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d); PORT=${PORT:-55432}
DIR_SPIKE=$(cd "$(dirname "$0")" && pwd)
RUN_AS=""; if [ "$(id -u)" = 0 ]; then chown -R postgres "$DIR"; RUN_AS="sudo -u postgres"; fi
$RUN_AS $BIN/initdb -D "$DIR/data" -A trust -U postgres >/dev/null
$RUN_AS $BIN/pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR" -l "$DIR/log" start >/dev/null
trap '$RUN_AS $BIN/pg_ctl -D "$DIR/data" stop -m fast >/dev/null; rm -rf "$DIR"' EXIT
PSQL="psql -h $DIR -p $PORT -U postgres -X -q -v ON_ERROR_STOP=1"
$PSQL -c "CREATE DATABASE spike" && $PSQL -d spike -f "$DIR_SPIKE/ledger_rls_spike.sql"

pass=0; fail=0
ok()   { echo "PASS  $1"; pass=$((pass+1)); }
bad()  { echo "FAIL  $1"; fail=$((fail+1)); }
expect_ok()   { if $PSQL -d spike -c "$2" >/dev/null 2>&1; then ok "$1"; else bad "$1"; fi; }
expect_fail() { local out; if out=$($PSQL -d spike -c "$2" 2>&1); then bad "$1 (unexpectedly succeeded)"; \
                elif echo "$out" | grep -q "$3"; then ok "$1"; else bad "$1 (wrong error: $out)"; fi; }

$PSQL -d spike -c "
INSERT INTO branches(code,name) SELECT 'B'||g, 'Branch '||g FROM generate_series(1,5) g;
INSERT INTO accounts(code,name,type) VALUES ('1100','Cash','asset'),('4000','Fees','income');
INSERT INTO accounting_periods(starts_on,ends_on,status) VALUES ('2026-11-01','2026-11-30','closed'),('2026-12-01','2026-12-31','open');"

POST_BAL="BEGIN;
WITH e AS (INSERT INTO journal_entries(posting_date,status,memo) VALUES ('2026-12-10','posted','fee') RETURNING id)
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit)
SELECT e.id,(SELECT id FROM accounts WHERE code='1100'),(SELECT id FROM branches WHERE code='B1'),500,0 FROM e
UNION ALL SELECT e.id,(SELECT id FROM accounts WHERE code='4000'),(SELECT id FROM branches WHERE code='B1'),0,500 FROM e;
COMMIT;"
# Lines must exist before the entry is posted (BEFORE INSERT trigger blocks lines on posted entries),
# so the real flow is: insert draft entry + lines, then flip to posted in the same transaction.
POST_FLOW="BEGIN;
INSERT INTO journal_entries(id,posting_date,memo) VALUES ('00000000-0000-0000-0000-000000000001','2026-12-10','fee');
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit) VALUES
 ('00000000-0000-0000-0000-000000000001',(SELECT id FROM accounts WHERE code='1100'),(SELECT id FROM branches WHERE code='B1'),500,0),
 ('00000000-0000-0000-0000-000000000001',(SELECT id FROM accounts WHERE code='4000'),(SELECT id FROM branches WHERE code='B1'),0,500);
UPDATE journal_entries SET status='posted' WHERE id='00000000-0000-0000-0000-000000000001';
COMMIT;"
expect_ok   "balanced journal posts" "$POST_FLOW"
expect_fail "lines cannot be added to a posted journal" "$POST_BAL" "cannot add lines to posted journal"
expect_fail "unbalanced journal rejected at commit" "BEGIN;
INSERT INTO journal_entries(id,posting_date) VALUES ('00000000-0000-0000-0000-000000000002','2026-12-11');
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit) VALUES
 ('00000000-0000-0000-0000-000000000002',(SELECT id FROM accounts WHERE code='1100'),(SELECT id FROM branches WHERE code='B2'),300,0),
 ('00000000-0000-0000-0000-000000000002',(SELECT id FROM accounts WHERE code='4000'),(SELECT id FROM branches WHERE code='B2'),0,299.99);
UPDATE journal_entries SET status='posted' WHERE id='00000000-0000-0000-0000-000000000002';
COMMIT;" "not balanced"
expect_fail "single-line journal rejected" "BEGIN;
INSERT INTO journal_entries(id,posting_date) VALUES ('00000000-0000-0000-0000-000000000003','2026-12-11');
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit) VALUES
 ('00000000-0000-0000-0000-000000000003',(SELECT id FROM accounts WHERE code='1100'),(SELECT id FROM branches WHERE code='B2'),0,0.00+1);
UPDATE journal_entries SET status='posted' WHERE id='00000000-0000-0000-0000-000000000003';
COMMIT;" "not balanced"
expect_fail "line with both debit and credit rejected" "INSERT INTO journal_entries(id,posting_date) VALUES ('00000000-0000-0000-0000-000000000004','2026-12-11');
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit) VALUES
 ('00000000-0000-0000-0000-000000000004',(SELECT id FROM accounts WHERE code='1100'),(SELECT id FROM branches WHERE code='B2'),5,5);" "check constraint"
expect_fail "posted line cannot be edited" "UPDATE journal_lines SET debit=600 WHERE entry_id='00000000-0000-0000-0000-000000000001' AND debit>0" "immutable"
expect_fail "posted line cannot be deleted" "DELETE FROM journal_lines WHERE entry_id='00000000-0000-0000-0000-000000000001'" "immutable"
expect_fail "posted entry cannot be deleted" "DELETE FROM journal_entries WHERE id='00000000-0000-0000-0000-000000000001'" "cannot be deleted"
expect_fail "posted entry memo cannot be changed" "UPDATE journal_entries SET memo='edited' WHERE id='00000000-0000-0000-0000-000000000001'" "immutable"
expect_ok   "reversal posts and original flips to reversed" "BEGIN;
INSERT INTO journal_entries(id,posting_date,reverses_id,memo) VALUES ('00000000-0000-0000-0000-000000000005','2026-12-12','00000000-0000-0000-0000-000000000001','reversal');
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit)
 SELECT '00000000-0000-0000-0000-000000000005',account_id,branch_id,credit,debit FROM journal_lines WHERE entry_id='00000000-0000-0000-0000-000000000001';
UPDATE journal_entries SET status='posted' WHERE id='00000000-0000-0000-0000-000000000005';
UPDATE journal_entries SET status='reversed' WHERE id='00000000-0000-0000-0000-000000000001';
COMMIT;"
expect_fail "posting into closed period rejected" "BEGIN;
INSERT INTO journal_entries(id,posting_date) VALUES ('00000000-0000-0000-0000-000000000006','2026-11-15');
INSERT INTO journal_lines(entry_id,account_id,branch_id,debit,credit) VALUES
 ('00000000-0000-0000-0000-000000000006',(SELECT id FROM accounts WHERE code='1100'),(SELECT id FROM branches WHERE code='B1'),1,0),
 ('00000000-0000-0000-0000-000000000006',(SELECT id FROM accounts WHERE code='4000'),(SELECT id FROM branches WHERE code='B1'),0,1);
UPDATE journal_entries SET status='posted' WHERE id='00000000-0000-0000-0000-000000000006';
COMMIT;" "not in an open period"
expect_fail "posting with no defined period rejected" "INSERT INTO journal_entries(posting_date,status) VALUES ('2027-03-01','posted')" "not in an open period"

# Composite FK: a payment cannot belong to a different branch than its invoice.
$PSQL -d spike -c "INSERT INTO invoices(branch_id,number,total) SELECT id,'INV-'||code||'-000001',100 FROM branches;"
expect_ok   "payment on same-branch invoice accepted" "INSERT INTO payments(branch_id,invoice_id,amount,idempotency_key)
 SELECT i.branch_id,i.id,100,'k1' FROM invoices i WHERE number='INV-B1-000001'"
expect_fail "payment on other-branch invoice rejected" "INSERT INTO payments(branch_id,invoice_id,amount)
 SELECT (SELECT id FROM branches WHERE code='B2'),i.id,100 FROM invoices i WHERE number='INV-B1-000001'" "foreign key"
expect_fail "duplicate idempotency key rejected" "INSERT INTO payments(branch_id,invoice_id,amount,idempotency_key)
 SELECT i.branch_id,i.id,100,'k1' FROM invoices i WHERE number='INV-B1-000001'" "duplicate key"
expect_fail "duplicate gateway reference rejected" "INSERT INTO payments(branch_id,invoice_id,amount,external_provider,external_ref)
 SELECT i.branch_id,i.id,50,'gw','tx-1' FROM invoices i WHERE number='INV-B1-000001';
 INSERT INTO payments(branch_id,invoice_id,amount,external_provider,external_ref)
 SELECT i.branch_id,i.id,50,'gw','tx-1' FROM invoices i WHERE number='INV-B1-000001'" "duplicate key"

# RLS as the application role.
SCOPE2="SET ROLE erp_app; SET app.branch_ids = '$($PSQL -d spike -Atc "SELECT string_agg(id::text, ',') FROM branches WHERE code IN ('B2','B3')")';"
n=$($PSQL -d spike -Atc "$SCOPE2 SELECT count(*) FROM invoices")
[ "$n" = 2 ] && ok "RLS: scoped user sees only 2 of 5 branches' invoices" || bad "RLS scoped count = $n"
n=$($PSQL -d spike -Atc "SET ROLE erp_app; SELECT count(*) FROM invoices")
[ "$n" = 0 ] && ok "RLS: no scope set → sees nothing (fail closed)" || bad "RLS unscoped count = $n"
n=$($PSQL -d spike -Atc "SET ROLE erp_app; SET app.all_branches='on'; SELECT count(*) FROM invoices")
[ "$n" = 5 ] && ok "RLS: organisation-wide scope sees all branches" || bad "RLS org count = $n"
$PSQL -d spike -c "INSERT INTO branches(code,name) VALUES ('B6','New branch'); INSERT INTO invoices(branch_id,number,total) SELECT id,'INV-B6-000001',1 FROM branches WHERE code='B6';"
n=$($PSQL -d spike -Atc "SET ROLE erp_app; SET app.all_branches='on'; SELECT count(*) FROM invoices")
[ "$n" = 6 ] && ok "RLS: newly created branch visible to org scope without config change" || bad "RLS new-branch count = $n"
expect_fail "RLS: scoped user cannot insert into another branch" "$SCOPE2 INSERT INTO invoices(branch_id,number,total) SELECT id,'X-1',1 FROM branches WHERE code='B1'" "row-level security"
expect_fail "branch with history cannot be deleted" "DELETE FROM branches WHERE code='B1'" "foreign key"

echo "----"; echo "Spike result: $pass passed, $fail failed"; [ "$fail" = 0 ]
