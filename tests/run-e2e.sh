#!/usr/bin/env bash
# Browser-Tests: erzeugt fehlende Testdateien, startet einen frischen Test-Server und lässt die Tests nacheinander laufen.
#   bash run-e2e.sh               alle Tests
#   bash run-e2e.sh e2e19 locks   nur diese (Namen aus der Liste unten)
# Logs: .output/logs/<name>.log, Screenshots: .output/shots/. Exit-Code 1, wenn ein Test scheitert.
set -u
cd "$(dirname "$0")"
export PORT="${PORT:-8790}"
OUT=.output
mkdir -p "$OUT/logs"

# Name | Umgebung | Zeitlimit (s) | Datei
TESTS="
e2e2m||900|e2e2.py
e2e2d|E2E_DESKTOP=1|900|e2e2.py
e2e3m||900|e2e3.py
e2e3d|E2E_DESKTOP=1|900|e2e3.py
e2e4||900|e2e4.py
e2e5||900|e2e5.py
e2e6d||900|e2e6.py
e2e6m|E2E_W=390|900|e2e6.py
locks||600|e2e-locks.py
e2e7||900|e2e7.py
e2e8||300|e2e8.py
e2e9||300|e2e9.py
e2e10||300|e2e10.py
e2e11||400|e2e11.py
e2e12||400|e2e12.py
e2e13||400|e2e13.py
e2e14||600|e2e14.py
e2e15||600|e2e15.py
e2e16||600|e2e16.py
e2e17||600|e2e17.py
e2e18||600|e2e18.py
e2e18b||300|e2e18b.py
e2e18c||300|e2e18c.py
e2e18d||300|e2e18d.py
e2e19||400|e2e19.py
e2e20||300|e2e20.py
"

python3 fixtures/make_fixtures.py || exit 1

server_up() { curl -s -o /dev/null "http://localhost:$PORT/__data"; }
SERVER=
start_server() {
  node mock/mock-server.cjs >> "$OUT/logs/server.log" 2>&1 &
  SERVER=$!
  for _ in $(seq 1 50); do server_up && return 0; sleep 0.1; done
  echo "Test-Server startet nicht, siehe $OUT/logs/server.log"
  exit 1
}
trap '[ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null' EXIT

if server_up; then
  echo "Auf Port $PORT läuft schon ein Server. Bitte beenden (z. B. pkill -f mock-server.cjs) oder PORT=… setzen."
  exit 1
fi
: > "$OUT/logs/server.log"
start_server

failed=0
ran=0
while IFS='|' read -r name envs limit file; do
  [ -z "$name" ] && continue
  if [ $# -gt 0 ] && ! printf '%s\n' "$@" | grep -qx "$name"; then continue; fi
  # Der Server stürzt selten ab, dann neu starten, damit nicht alle folgenden Tests scheitern.
  kill -0 "$SERVER" 2>/dev/null || { echo "  (Test-Server neu gestartet)"; start_server; }
  log="$OUT/logs/$name.log"
  env $envs timeout "$limit" python3 "e2e/$file" > "$log" 2>&1
  code=$?
  summary=$(grep -E 'Prüfungen' "$log" | tail -1)
  ran=$((ran + 1))
  # Exit-Code 0 heißt: alle Prüfungen bestanden. Ohne Zusammenfassung ist der Test vorher abgebrochen.
  if [ $code -eq 0 ] && [ -n "$summary" ]; then
    echo "ok     $name: $summary"
  else
    failed=$((failed + 1))
    echo "FEHLER $name (Exit $code): ${summary:-keine Zusammenfassung} – siehe $log"
  fi
done <<< "$TESTS"

if [ $ran -eq 0 ]; then echo "Keinen Test mit diesem Namen gefunden."; exit 1; fi
echo "$((ran - failed)) von $ran Browser-Tests ohne Fehler."
[ $failed -eq 0 ]
