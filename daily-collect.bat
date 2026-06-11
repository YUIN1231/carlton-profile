@echo off
cd /d "%~dp0"
if not exist logs mkdir logs
echo ===== %date% %time% ===== >> logs\daily.log
node scripts\fetch-pedestrian-data.mjs >> logs\daily.log 2>&1
node scripts\fetch-pedestrian-history.mjs >> logs\daily.log 2>&1
node scripts\fetch-clue-data.mjs >> logs\daily.log 2>&1
node scripts\fetch-building-permits.mjs >> logs\daily.log 2>&1
node scripts\fetch-pedestrian-hourly-profile.mjs >> logs\daily.log 2>&1
node scripts\build-carlton-state.mjs >> logs\daily.log 2>&1
node scripts\snapshot-places.mjs >> logs\daily.log 2>&1
node scripts\diff-snapshots.mjs >> logs\daily.log 2>&1
node scripts\build-timeline.mjs >> logs\daily.log 2>&1
node scripts\extract-busy-periods.mjs >> logs\daily.log 2>&1
node scripts\cross-reference-busy.mjs >> logs\daily.log 2>&1
node scripts\analyze-review-signals.mjs >> logs\daily.log 2>&1
node scripts\cross-reference-reputation-traffic.mjs >> logs\daily.log 2>&1
