#!/bin/sh
# Run on the server while a load test runs: every container's CPU and memory,
# and the load average, every few seconds, as CSV.
#
#   sh sample-host.sh > host-$(date -u +%Y%m%dT%H%M%SZ).csv      Ctrl+C to stop
#   sh sample-host.sh 10 > host.csv                                every 10 s
interval=${1:-5}
echo "time,container,cpu_percent,memory_used,memory_percent,load_1min"
while :; do
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  load=$(cut -d' ' -f1 /proc/loadavg)
  docker stats --no-stream --format '{{.Name}},{{.CPUPerc}},{{.MemUsage}},{{.MemPerc}}' |
    while IFS=, read -r name cpu memory memory_percent; do
      echo "$now,$name,${cpu%\%},${memory%% /*},${memory_percent%\%},$load"
    done
  sleep "$interval"
done
