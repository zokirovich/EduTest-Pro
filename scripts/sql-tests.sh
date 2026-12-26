#!/usr/bin/env bash
# SQL (RLS va biznes mantiq) testlari: toza bazaga barcha migratsiyalar qo'llanadi, keyin har test
# fayli ishga tushiriladi. Har fayl oxirida "== JAMI ==" qatori bo'ladi; "HAMMASI YASHIL" bo'lmasa
# yoki psql xato bersa — chiqish kodi 1 (CI to'xtaydi).
#
# Ulanish standart PG* o'zgaruvchilari orqali (PGHOST, PGPORT, PGUSER, PGPASSWORD).
# Baza nomi: SQL_TEST_DB (standart: edutest_ci) — mavjud bo'lsa o'CHIRILIB qayta yaratiladi,
# shuning uchun bu skriptni HECH QACHON haqiqiy (production) bazaga qaratmang.
#
#   PGHOST=localhost PGUSER=postgres PGPASSWORD=postgres bash scripts/sql-tests.sh
set -euo pipefail

DB="${SQL_TEST_DB:-edutest_ci}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PSQL=(psql -X -q -v ON_ERROR_STOP=1)
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"

case "$DB" in
  postgres | template0 | template1) echo "SQL_TEST_DB=$DB ishlatib bo'lmaydi" >&2; exit 2 ;;
esac

echo "== Baza: $DB (qayta yaratiladi)"
"${PSQL[@]}" -d postgres -c "drop database if exists \"$DB\"" -c "create database \"$DB\""

echo "== Supabase muhiti (bootstrap)"
"${PSQL[@]}" -d "$DB" -f "$ROOT/supabase/tests/ci/bootstrap.sql"

for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "== Migratsiya: $(basename "$f")"
  "${PSQL[@]}" -d "$DB" -f "$f"
done

failed=0
for f in "$ROOT"/supabase/tests/*_test.sql; do
  name="$(basename "$f")"
  out="$("${PSQL[@]}" -At -d "$DB" -f "$f" 2>&1)" || {
    echo "❌ $name: psql xatosi"
    echo "$out" | tail -20
    failed=1
    continue
  }
  total="$(echo "$out" | grep '^== JAMI ==' || true)"
  if [[ "$total" == *"HAMMASI YASHIL"* ]]; then
    echo "✅ $name: $(echo "$total" | cut -d'|' -f2)"
  else
    echo "❌ $name: ${total:-JAMI qatori topilmadi}"
    # yiqilgan tekshiruvlar (natija ustunida FAIL)
    echo "$out" | grep -i 'FAIL' | head -30 || true
    failed=1
  fi
done

if [[ $failed -ne 0 ]]; then
  echo "SQL testlari YIQILDI"
  exit 1
fi
echo "SQL testlari: hammasi yashil"
