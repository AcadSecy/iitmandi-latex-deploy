"""Print one drill run as a timeline in seconds from the stop signal.

Zero is Docker's "kill" event for the old app container (SIGTERM from Compose).
Usage: python3 timeline.py out/<label>
"""
import datetime as dt
import json
import re
import sys
from pathlib import Path

D = Path(sys.argv[1])


def iso(ts):
    return dt.datetime.fromisoformat(ts.rstrip("Z")[:26]).replace(tzinfo=dt.timezone.utc).timestamp()


rows = []
events = []
for line in (D / "docker-events.txt").read_text().splitlines():
    p = line.split()
    # The app container, also under Compose's temporary "<id>_<name>" during a recreate.
    if len(p) > 3 and p[2].endswith("-app"):
        events.append((int(p[0]) / 1e9, p[1], p[3].rsplit(":", 1)[-1][:8]))
kill = next(t for t, a, _ in events if a == "kill")
T = lambda t: round(t - kill, 1)

for t, a, img in events:
    rows.append((T(t), f"container {a} ({img})"))

for name in ["app-stdout-old.txt", "app-stdout-new.txt"]:
    f = D / name
    if not f.exists():
        continue
    for line in f.read_text(errors="replace").splitlines():
        m = re.match(r"(\S+Z) (\*\*\* (Running /etc/my_init\.(pre_shutdown\.d|d)/(\S+)|Booting runit|Shutting down runit|Killing all)|>> Setting permissions)", line)
        if m:
            t = iso(m.group(1))
            if t >= kill - 1:
                rows.append((T(t), name.split("-")[2].split(".")[0] + ": " + line[31:].strip()[:70]))

last = None
for line in (D / "probe.jsonl").read_text().splitlines():
    try:
        j = json.loads(line)
    except ValueError:
        continue
    key = (j["status"], j["login"], j["login_page"])
    if key != last and j["t"] >= kill - 1:
        rows.append((T(j["t"]), f"probe /status {j['status']} {j['status_body'][:22]!r}, /login {j['login']} {j['login_page']}"))
    last = key

f = D / "clsi-probe.txt"
if f.exists():
    last = None
    for line in f.read_text().splitlines():
        p = line.split()
        if len(p) < 2:
            continue
        code = p[1]
        if code != last and float(p[0]) >= kill - 1:
            rows.append((T(float(p[0])), f"compile service (CLSI) {'answering' if code == '200' else 'not answering' if code == '000' else 'container gone'}"))
        last = code

f = D / "mongo.jsonl"
if f.exists():
    last = None
    for line in f.read_text().splitlines():
        try:
            j = json.loads(line)
        except ValueError:
            continue
        key = (tuple(j["marks"]), j["toks"])
        if key != last:
            rows.append((T(j["t"]), f"mongo copy: markers {list(j['marks'])}, {j['toks']} typed tokens"))
        last = key

f = D / "deploy.txt"
for line in f.read_text().splitlines():
    t, rest = line.split(" ", 1)
    if "event" in rest or re.search(r"Container \S+-app ", rest):
        rows.append((T(float(t)), "deployer: " + re.sub(r'"(old|new|image)": "[^"]+", ?', "", rest.strip())[:80]))

f = D / "events.jsonl"
if f.exists():
    keep = {"probe_down", "probe_up", "b_online", "a_editor_ready_again", "b_edit_reached_a_after_recovery",
            "a_compile_clicked", "stop_signal_seen", "recreate_seen", "dialog", "a_typing_refused",
            "b_clicked_try_now", "recompile_clicked", "recompile_result", "recovered_marker_acked",
            "a_manual_reload", "compile_recovery"}
    last_view = {}
    refused = 0
    for line in f.read_text().splitlines():
        j = json.loads(line)
        k = j["kind"]
        if j["t"] < kill - 70:
            continue
        if k == "a_typing_refused":
            refused += 1
            if refused > 1:
                continue
        if k == "view":
            sig = (j.get("page"), j.get("editable"), tuple(j.get("notes", [])))
            if last_view.get(j["who"]) == sig:
                continue
            last_view[j["who"]] = sig
            rows.append((T(j["t"]), f"user {j['who']} sees {j['page']}{' (editable)' if j['editable'] else ' (read-only)'}: {', '.join(j['notes'])}"))
        elif k == "compile_response":
            st = (j.get("body") or {}).get("status")
            if st or j["http"] != 200:
                rows.append((T(j["t"]), f"user {j['who']} compile response HTTP {j['http']} status {st}"))
        elif k in keep:
            extra = {x: j[x] for x in j if x not in ("t", "rel", "kind")}
            rows.append((T(j["t"]), k + (" " + json.dumps(extra) if extra else "")))
        elif k in ("typed_tokens",):
            pass
        elif k in ("final_check", "final_pdf", "zip", "timeline"):
            rows.append((T(j["t"]), k + " " + json.dumps({x: j[x] for x in j if x not in ("t", "rel", "kind", "typed")})[:400]))

for t, r in sorted(rows, key=lambda r: r[0]):
    print(f"{t:8.1f}  {r}")
