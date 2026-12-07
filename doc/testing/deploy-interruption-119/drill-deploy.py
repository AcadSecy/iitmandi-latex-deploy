#!/usr/bin/env python3
"""Replace the drill app container the way deploy/server/deploy.py does.

Loads deploy.py from this folder (copied from deploy/server) and uses its own
env(), compose() and .env writing, then the same "config --quiet" and
"up -d --remove-orphans" calls. Only the target differs: COMPOSE is this
folder, and readiness is checked on the drill container and the drill front
proxy instead of the live names. The image pull, label checks, git checkout,
compose file copy and compile-image retag all happen in deploy.py before the
old container is stopped, so they cannot add to the interruption; they are
skipped here so nothing can touch the live configuration.

Usage: python3 drill-deploy.py <new-image>
"""
import importlib.util
import json
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("deployer", HERE / "deploy.py")
deployer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployer)
deployer.COMPOSE = HERE


def mark(event, **data):
    print(json.dumps({"t": round(time.time(), 3), "event": event, **data}), flush=True)


def wait_ready(image):
    """deploy.wait_ready with the drill container name and port."""
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        try:
            actual = deployer.run("docker", "inspect", "-f", "{{.Config.Image}} {{.State.Running}}",
                                  APP, capture=True).strip()
            with urllib.request.urlopen("http://127.0.0.1:18119/status", timeout=5) as response:
                if actual == image + " true" and response.status == 200:
                    return
        except (OSError, deployer.subprocess.CalledProcessError):
            pass
        time.sleep(5)
    raise RuntimeError("app did not become ready within 15 minutes")


image = sys.argv[1]
current = deployer.env(HERE / ".env")
APP = current["DRILL_NAME"] + "-app"
if not APP.startswith("wf-"):
    raise SystemExit("DRILL_NAME in .env must start with wf-")
mark("start", old=current.get("LATEX_IMAGE"), new=image)
current["LATEX_IMAGE"] = image
(HERE / ".env").write_text("".join(f"{k}={v}\n" for k, v in current.items()))
deployer.compose("config", "--quiet")
mark("compose_up")
deployer.compose("up", "-d", "--remove-orphans")
mark("compose_up_returned")
wait_ready(image)
mark("wait_ready_returned", image=image)
