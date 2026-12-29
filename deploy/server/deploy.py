#!/usr/bin/env python3
"""Deploy a tested, commit-tagged amd64 image; poll staging from a systemd timer.

Only the public staging branch is followed automatically. A candidate can be
installed explicitly with --commit after its GitHub Actions checks pass; only
the automatic path asks for the signature of the staging build.
--hold stops the timer from following staging until --resume; explicit
--commit deployments, such as a rollback, still run during the hold.
--hours 03:00-06:00 lets the timer change the platform only between these
times in India; --hours any lets it do so at once again, as when never set.
--fewer-than 3 lets the timer change the platform only while fewer than 3
people have a project open; --fewer-than any removes that limit.
--git on starts Git access (clone, pull and push) with the installed version,
and --git off takes it away; both interrupt everyone, as a deployment does.
"""
import argparse
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import urllib.request

ROOT = Path(os.environ.get("LATEX_ROOT", "/srv/iitmandi-latex"))
REPO = "https://github.com/AcadSecy/iitmandi-latex-deploy.git"
IMAGE = "ghcr.io/acadsecy/iitmandi-latex-server"
COMPOSE = ROOT / "compose"
STATE = ROOT / "deploy"
# Images are signed by the workflow run that built them, with GitHub's own proof
# of which workflow and branch that was. A run on any other branch gets another
# name, so only what went through the review of staging is accepted.
SIGNER = "https://github.com/AcadSecy/iitmandi-latex-deploy/.github/workflows/pi-image.yml@"
SIGNER_ISSUER = "https://token.actions.githubusercontent.com"
COSIGN = ("ghcr.io/sigstore/cosign/cosign:v2.6.3"
          "@sha256:4bedb8de1c5c1abd8dea60de704ba449402d238623fa8bb33d2ccaa9beffcbf5")


def run(*args, cwd=None, capture=False):
    return subprocess.run(args, cwd=cwd, check=True, text=True, encoding="utf-8",
                          timeout=90 if args[0] == "git" else 1800,
                          stdout=subprocess.PIPE if capture else None).stdout


def env(path):
    if not path.exists():
        return {}
    return dict(line.split("=", 1) for line in path.read_text(encoding="utf-8").splitlines()
                if line and not line.startswith("#") and "=" in line)


def verify_signature(digest, ref="refs/heads/staging"):
    """Raise unless the workflow run on `ref` signed this image."""
    try:
        run("docker", "run", "--rm", COSIGN, "verify", "--output", "text",
            "--certificate-identity", SIGNER + ref,
            "--certificate-oidc-issuer", SIGNER_ISSUER, IMAGE + "@" + digest, capture=True)
    except subprocess.CalledProcessError:
        raise RuntimeError("the image is not signed by the build of " + ref + "; to install it all the same, "
                           "for example after a sigstore outage, check it and use --commit") from None


def held(commit):
    """Report a hold and return True when a staging poll must change nothing."""
    if commit:
        return False
    try:
        reason = (STATE / "hold").read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return False
    try:
        print("held, staging is not followed: " + reason, flush=True)
    except UnicodeEncodeError:
        safe = reason.encode("ascii", "backslashreplace").decode("ascii")
        print("held, staging is not followed: " + safe, flush=True)
    return True


def hold(reason):
    STATE.mkdir(parents=True, exist_ok=True)
    write_setting("hold", time.strftime("%Y-%m-%dT%H:%M:%S%z ") + reason)
    print("held until --resume; --commit still deploys", flush=True)


def resume():
    (STATE / "hold").unlink(missing_ok=True)
    print("resumed; the next timer run follows staging", flush=True)


INDIA = datetime.timezone(datetime.timedelta(hours=5, minutes=30))


def now_in_india():
    return datetime.datetime.now(INDIA)


def parse_hours(text):
    """Return "03:00-06:00" as two times; a second time before the first is the next day."""
    clock = r"([01][0-9]|2[0-3]):([0-5][0-9])"
    match = re.fullmatch(f"{clock}-{clock}", text.strip())
    if not match or match[1] + match[2] == match[3] + match[4]:
        raise ValueError(f'hours are written as 03:00-06:00, not "{text.strip()}"')
    return (datetime.time(int(match[1]), int(match[2])),
            datetime.time(int(match[3]), int(match[4])))


def _fsync_dir(directory):
    fd = os.open(directory, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def write_atomic(path, data, mode=None):
    """Write `data` to `path` via a temp file, fsync, and os.replace."""
    if isinstance(data, str):
        data = data.encode()
    path = Path(path)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}-", dir=path.parent)
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        if mode is not None:
            os.chmod(tmp_path, mode)
        os.replace(tmp_path, path)
        _fsync_dir(path.parent)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


def copy_atomic(src, dst, mode=None):
    """Copy `src` to `dst` atomically, keeping `src`'s mode unless `mode` is set."""
    src = Path(src)
    dst = Path(dst)
    data = src.read_bytes()
    if mode is None:
        mode = src.stat().st_mode & 0o777
    write_atomic(dst, data, mode=mode)


def write_setting(name, text):
    """Replace a one-line file in STATE in one step."""
    write_atomic(STATE / name, text + "\n")


def set_hours(text):
    if text == "any":
        (STATE / "hours").unlink(missing_ok=True)
        print("staging is installed at any time", flush=True)
        return
    parse_hours(text)
    STATE.mkdir(parents=True, exist_ok=True)
    write_setting("hours", text.strip())
    print(f"staging is installed between {text.strip()} India time; --commit still deploys at once", flush=True)


def outside_hours(commit, sha):
    """Report the hours and return True when a staging poll has to wait for them."""
    if commit:
        return False
    try:
        text = (STATE / "hours").read_text(encoding="utf-8")
    except FileNotFoundError:
        return False
    start, end = parse_hours(text)
    now = now_in_india().time()
    if (start <= now < end) if start < end else (now >= start or now < end):
        return False
    print(f"{sha} waits for {text.strip()} India time", flush=True)
    return True


def set_fewer_than(text):
    if text.strip() == "any":
        (STATE / "fewer-than").unlink(missing_ok=True)
        print("staging is installed however many people have a project open", flush=True)
        return
    limit = parse_fewer_than(text)
    STATE.mkdir(parents=True, exist_ok=True)
    write_setting("fewer-than", str(limit))
    print(f"staging is installed while fewer than {limit} people have a project open; "
          "--commit still deploys at once", flush=True)


def parse_fewer_than(text):
    if not re.fullmatch(r"[1-9][0-9]{0,3}", text.strip()):
        raise ValueError(f'the number of people is a whole number from 1, not "{text.strip()}"')
    return int(text)


def people_online():
    """Count the people who have a project open, each once however many tabs they have.

    Everyone who came by a link without signing in shares one user id, so those
    are counted by connection.
    """
    try:
        running = run("docker", "inspect", "-f", "{{.State.Running}}", "iitmandi-latex", capture=True).strip()
    except subprocess.CalledProcessError:
        return 0  # no app, so nobody is in it and an update may be what brings it back
    if running != "true":
        return 0
    try:
        clients = json.loads(run("docker", "exec", "iitmandi-latex", "curl", "-sS", "--fail", "--max-time", "10",
                                 "http://127.0.0.1:3026/clients", capture=True))
        people = {client["client_id"] if client.get("user_id") in (None, "anonymous-user") else client["user_id"]
                  for client in clients if client.get("project_id")}
    except subprocess.CalledProcessError as error:
        if error.returncode == 7:
            return 0  # the connections' own service is down, so no editor is connected
        raise RuntimeError("could not count the people online, so nothing is installed; "
                           "--fewer-than any or --commit installs all the same") from None
    except (ValueError, KeyError, TypeError, AttributeError):
        raise RuntimeError("could not read who is online, so nothing is installed; "
                           "--fewer-than any or --commit installs all the same") from None
    return len(people)


def too_many_people(commit, sha):
    """Report it and return True when a staging poll has to wait for a quieter moment."""
    if commit:
        return False
    try:
        text = (STATE / "fewer-than").read_text(encoding="utf-8")
    except FileNotFoundError:
        return False
    limit = parse_fewer_than(text)
    people = people_online()
    if people < limit:
        return False
    print(f"{sha} waits until fewer than {limit} people have a project open; now {people}", flush=True)
    return True


def compose(*args):
    try:
        run("docker", "compose", *args, cwd=COMPOSE)
    except subprocess.CalledProcessError:
        # The app waits for MongoDB's health check; say why it never passed.
        problem = database_problem() if args[0] == "up" else None
        if problem:
            raise RuntimeError(problem) from None
        raise


def database_problem():
    """Return why MongoDB kept the app from starting, or None if it did not."""
    try:
        container = run("docker", "compose", "ps", "--all", "--quiet", "mongo",
                        cwd=COMPOSE, capture=True).strip()
        if not container:
            return None
        state = json.loads(run("docker", "inspect", "-f", "{{json .State}}", container, capture=True))
    except (OSError, ValueError, subprocess.CalledProcessError):
        return None
    status = state.get("Status")
    if status in ("exited", "dead", "restarting"):
        what = "keeps restarting" if status == "restarting" else "stopped"
        return (f"MongoDB {what} (exit code {state.get('ExitCode')}), so the app was not started; "
                f"see docker compose logs mongo in {COMPOSE}")
    health = state.get("Health") or {}
    if status != "running" or health.get("Status") != "unhealthy":
        return None
    output = ((health.get("Log") or [{}])[-1].get("Output") or "").strip().splitlines()
    return ("MongoDB is unhealthy, so the app was not started: "
            + (output[-1][:500] if output else "its health check printed nothing"))


def status_urls(published):
    """Return a /status URL for each TCP port Docker publishes for the app.

    LATEX_PORT may be a bare port or ADDRESS:PORT, so a binding to every
    address is probed on loopback and a binding to one address on that address.
    """
    urls = set()
    for target, bindings in (published or {}).items():
        if not target.endswith("/tcp"):
            continue
        for binding in bindings or []:
            port = binding.get("HostPort")
            if not port:
                continue
            host = binding.get("HostIp") or "0.0.0.0"
            if host in ("0.0.0.0", "::"):
                host = "127.0.0.1"
            elif ":" in host:
                host = f"[{host}]"
            urls.add(f"http://{host}:{port}/status")
    return sorted(urls)


# The files of compose/ that come from the deployed commit. Compose reads
# GIT_FILE only while Git access is on (use_git_file); older commits lack it.
GIT_FILE = "git-access.yml"
MANAGED_FILES = ("docker-compose.yml", "server.env", "mongodb-init-replica-set.js", "git-access.yml")
# Each deployment attempt copies compose/ to a before-* directory first. Keep
# the newest ones, and always the copy last-success.json names for a rollback.
KEEP_CONFIG_COPIES = 14
# The logs of the app live in its container. Those of a replaced container are
# kept under STATE/logs: at most this old and, but for the newest, this large.
LOG_KEEP_DAYS = 14
LOG_KEEP_BYTES = 500 * 1024 * 1024
LOG_MIN_FREE_BYTES = 5 * 1024**3
# A candidate that keeps crashing at start is reported after this many seconds
# instead of after 15 minutes. It must also have restarted this many times. A
# few restarts early on are normal: after a reboot the app restarts until
# MongoDB has a primary.
CRASH_LOOP_AFTER = 180
CRASH_LOOP_RESTARTS = 3


def use_git_file(settings, on):
    """Name GIT_FILE in COMPOSE_FILE of .env, or take it out again.

    Without COMPOSE_FILE, Compose reads docker-compose.yml and, if it is there,
    docker-compose.override.yml, so both have to be named next to GIT_FILE.
    """
    default = ["docker-compose.yml", "docker-compose.override.yml"]
    files = [name for name in settings.get("COMPOSE_FILE", "").split(":") if name and name != GIT_FILE]
    if set(files) <= set(default):  # nobody has named files of their own
        files = [name for name in default if (COMPOSE / name).exists()] if on else []
    settings.pop("COMPOSE_FILE", None)
    if on or files:
        settings["COMPOSE_FILE"] = ":".join(files + [GIT_FILE] * on)


def reads_git_file(settings):
    return GIT_FILE in settings.get("COMPOSE_FILE", "").split(":")


def wait_git():
    """Raise unless the Git service becomes healthy within three minutes."""
    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        try:
            health = run("docker", "inspect", "-f", "{{.State.Health.Status}}", "iitmandi-latex-git", capture=True)
        except (OSError, subprocess.CalledProcessError):
            health = ""
        if health.strip() == "healthy":
            return
        time.sleep(5)
    raise RuntimeError("the Git service is not healthy after 3 minutes; see docker compose logs git in " + str(COMPOSE))


def prune_app_logs(logs):
    """Delete copies that are too old, then the oldest while all are too large."""
    for cut_off in logs.glob(".partial-*"):
        shutil.rmtree(cut_off, ignore_errors=True)
    copies = sorted(p for p in logs.iterdir() if re.fullmatch(r"\d{8}T\d{6}Z-(update|rollback)", p.name))
    oldest = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=LOG_KEEP_DAYS)
    sizes = {p: sum(f.lstat().st_size for f in p.rglob("*") if f.is_file()) for p in copies}
    for old in copies[:-1]:
        if old.name < oldest.strftime("%Y%m%dT%H%M%SZ") or sum(sizes.values()) > LOG_KEEP_BYTES:
            shutil.rmtree(old)
            del sizes[old]


def save_app_logs(label):
    """Copy the app's logs out of the container that is about to be replaced.

    Only this server's user can read the copies. Whatever goes wrong here is
    printed and never stops the update.
    """
    stage = None
    try:
        logs = STATE / "logs"
        logs.mkdir(mode=0o700, parents=True, exist_ok=True)
        if shutil.disk_usage(logs).free < LOG_MIN_FREE_BYTES:
            raise OSError("too little free disk")
        stage = Path(tempfile.mkdtemp(prefix=".partial-", dir=logs))
        subprocess.run(["docker", "cp", "iitmandi-latex:/var/log/overleaf/.", str(stage)],
                       check=True, capture_output=True, timeout=60)
        stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        os.replace(stage, logs / f"{stamp}-{label}")
        prune_app_logs(logs)
    except Exception as error:
        detail = getattr(error, "stderr", None) or b""
        print(f"app logs not kept ({label}): {error} {detail[-200:]!r}", flush=True)
    finally:
        if stage is not None:
            shutil.rmtree(stage, ignore_errors=True)


def prune_config_copies(protected=()):
    """Delete before-* copies beyond the newest KEEP_CONFIG_COPIES.

    The copy that last-success.json records as config_backup is kept however
    old it is, since a manual rollback restores from it. Keep the copies
    needed by ongoing attempts too.
    """
    try:
        named = Path(json.loads((STATE / "last-success.json").read_text(encoding="utf-8"))["config_backup"]).parent
    except (OSError, ValueError, KeyError, TypeError):
        named = None
    copies = sorted((path for path in STATE.glob("before-*")
                     if path.is_dir() and not path.is_symlink()), key=lambda path: path.name)
    for old in copies[:-KEEP_CONFIG_COPIES]:
        if old != named and old not in protected:
            try:
                shutil.rmtree(old)
            except OSError as error:
                print(f"could not delete old configuration copy {old.name}: {error}", flush=True)


def restore_configuration(backup):
    """Put back the managed files and .env from a before-* copy."""
    for name in (*MANAGED_FILES, ".env"):
        saved = backup / name
        destination = COMPOSE / name
        if saved.is_file():
            saved_mode = saved.stat().st_mode & 0o777
            if (destination.is_file()
                    and (destination.stat().st_mode & 0o777) == saved_mode
                    and destination.read_bytes() == saved.read_bytes()):
                continue
            copy_atomic(saved, destination, mode=saved_mode)
        else:
            destination.unlink(missing_ok=True)


def sync_configuration_copy(backup):
    """Flush the rollback copy before an attempt can refer to it."""
    for directory, _, names in os.walk(backup, topdown=False):
        for name in names:
            with (Path(directory) / name).open("rb") as handle:
                os.fsync(handle.fileno())
        _fsync_dir(directory)
    _fsync_dir(backup.parent)


def inspect_image_id(name):
    result = subprocess.run(["docker", "image", "inspect", "-f", "{{.Id}}", name],
                            text=True, encoding="utf-8", errors="replace",
                            capture_output=True, timeout=30)
    if result.returncode:
        if "No such image:" in result.stderr:
            return ""
        result.check_returncode()
    return result.stdout.strip()


def restore_compile_image(compile_name, previous_base):
    """Point `compile_name` back at `previous_base`, or remove it if it was absent."""
    if not compile_name:
        return
    current_id = inspect_image_id(compile_name)
    if previous_base:
        if current_id != previous_base:
            run("docker", "tag", previous_base, compile_name)
    elif current_id:
        run("docker", "image", "rm", compile_name)


def deployed_commit(settings):
    deployed = STATE / "deployed-commit"
    try:
        commit = deployed.read_text(encoding="utf-8").strip()
    except (FileNotFoundError, UnicodeDecodeError):
        commit = ""
    if re.fullmatch(r"[0-9a-f]{40}", commit):
        return commit
    try:
        last = json.loads((STATE / "last-success.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None
    commit = last.get("commit") if isinstance(last, dict) else None
    if isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}", commit):
        image = IMAGE + ":" + commit
        if last.get("image") == settings.get("LATEX_IMAGE") == image:
            write_atomic(deployed, commit + "\n")
            return commit
    return None


def is_installed(settings, image, sha):
    return settings.get("LATEX_IMAGE") == image and deployed_commit(settings) == sha


def clear_completed_attempt():
    """If last-success.json already records attempt.json, finish its cleanup."""
    try:
        attempt = json.loads((STATE / "attempt.json").read_text(encoding="utf-8"))
        last = json.loads((STATE / "last-success.json").read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return False
    commit = attempt.get("commit") if isinstance(attempt, dict) else None
    backup = attempt.get("config_backup") if isinstance(attempt, dict) else None
    if not (isinstance(last, dict)
            and isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}", commit)
            and isinstance(backup, str) and backup
            and last.get("commit") == commit
            and last.get("config_backup") == backup):
        return False
    deployed = STATE / "deployed-commit"
    if not deployed.is_file() or deployed.read_bytes().strip() != commit.encode("ascii"):
        write_atomic(deployed, commit + "\n")
    (STATE / "attempt.json").unlink(missing_ok=True)
    return True


def install_committed_deployer():
    """Finish replacing deploy.py after the attempt record has been removed."""
    if (STATE / "attempt.json").exists():
        return
    try:
        last = json.loads((STATE / "last-success.json").read_text(encoding="utf-8"))
        staged = Path(last["config_backup"]).parent / "next-deploy.py"
    except (OSError, ValueError, KeyError, TypeError):
        return
    if staged.is_file():
        copy_atomic(staged, ROOT / "deploy.py")
        staged.unlink()


def stop_first_install(settings, attempt):
    compose("stop", "sharelatex", *(["git"] if reads_git_file(settings) else []))
    if attempt.get("activating"):
        attempt["activating"] = False
        write_atomic(STATE / "attempt.json", json.dumps(attempt) + "\n")


def undo_cut_off_attempt(restore_services=False):
    """Undo an attempt that a reboot or a killed script cut off before its end.

    Its configuration is in place, so without this the version it was
    installing would count as the one to fall back to. When `restore_services`
    is True, also bring the containers back to that configuration and remove
    attempt.json. Returns the attempt with its previous image resolved, or
    None if the last one ended by itself.
    """
    if clear_completed_attempt():
        return None  # finished; cut off only before removing attempt.json
    try:
        attempt = json.loads((STATE / "attempt.json").read_text(encoding="utf-8"))
        backup = Path(attempt["config_backup"])
        installing = IMAGE + ":" + attempt["commit"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if not attempt["config_backup"] or not backup.is_dir():
        return None
    before_settings = env(backup / ".env")
    before = before_settings.get("LATEX_IMAGE")
    previous = attempt.get("previous_image", before)
    if "previous_image" not in attempt and before == installing:
        if not is_installed(before_settings, installing, attempt["commit"]):
            previous = None  # older attempts saved the bootstrap image as if it were live
    current = env(COMPOSE / ".env")
    current_image = current.get("LATEX_IMAGE")
    if before:
        if current_image not in (installing, before):
            return None  # someone has set up another version by hand since
    elif current_image not in (installing, None):
        return None  # someone has set up another version by hand since
    print("the last deployment was cut off; starting again from " + backup.parent.name, flush=True)
    if not previous and current_image == installing and (
        attempt.get("activating") or "previous_image" not in attempt
    ):
        stop_first_install(current, attempt)
    restore_configuration(backup)
    if isinstance(attempt.get("git_access"), bool):
        if attempt["git_access"]:
            (STATE / "git-access").touch()
        else:
            (STATE / "git-access").unlink(missing_ok=True)
    if isinstance(attempt.get("compile_image"), str):
        compile_name = (attempt.get("compile_image_name")
                        or env(COMPOSE / "server.env").get("TEX_LIVE_DOCKER_IMAGE")
                        or env(backup / "server.env").get("TEX_LIVE_DOCKER_IMAGE"))
        restore_compile_image(compile_name, attempt["compile_image"])
    if restore_services:
        if previous:
            save_app_logs("rollback")
            compose("up", "-d", "--remove-orphans")
            wait_ready(previous)
            if reads_git_file(before_settings):
                wait_git()
        (STATE / "attempt.json").unlink(missing_ok=True)
    return attempt | {"previous_image": previous}


def recover_cut_off_attempt(quiet=False):
    """Best-effort recovery when a run exits before replacing the cut-off attempt."""
    if not (STATE / "attempt.json").exists():
        return
    try:
        undo_cut_off_attempt(restore_services=True)
    except Exception as error:
        if not quiet:
            raise
        print(f"could not finish recovering the cut-off deployment: {error}", flush=True)


def app_log_tail(lines=15):
    """Return the app container's last log lines, each cut to 300 characters."""
    try:
        output = subprocess.run(["docker", "logs", "--tail", str(lines), "iitmandi-latex"],
                                text=True, encoding="utf-8", errors="replace",
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                timeout=30).stdout or ""
    except (OSError, subprocess.SubprocessError):
        return "(the app's log could not be read)"
    return "\n".join("    " + line[:300] for line in output.splitlines()[-lines:])


def wait_ready(image):
    inspection_format = ("{{.RestartCount}} {{.Config.Image}} {{.State.Running}} "
                         "{{json .NetworkSettings.Ports}}")
    started = time.monotonic()
    deadline = started + 900
    first_restarts = None
    while time.monotonic() < deadline:
        try:
            result = run("docker", "inspect", "-f", inspection_format,
                         "iitmandi-latex", capture=True)
        except (OSError, subprocess.CalledProcessError):
            pass
        else:
            restarts, actual, running, published = result.strip().split(" ", 3)
            if actual == image and running == "true":
                for url in status_urls(json.loads(published)):
                    try:
                        with urllib.request.urlopen(url, timeout=5) as response:
                            if response.status == 200:
                                return
                    except OSError:
                        continue
            if actual == image:
                restarts = int(restarts)
                if first_restarts is None or restarts < first_restarts:
                    first_restarts = restarts  # first look, or a new container
                elapsed = time.monotonic() - started
                if (restarts - first_restarts >= CRASH_LOOP_RESTARTS
                        and elapsed >= CRASH_LOOP_AFTER):
                    raise RuntimeError(
                        f"app keeps restarting ({restarts - first_restarts} restarts in "
                        f"{elapsed:.0f} s) and never answered /status; its last log lines:\n"
                        + app_log_tail())
        time.sleep(5)
    raise RuntimeError("app did not become ready within 15 minutes")


def pull(image, sha, signed):
    """Pull an image and return its labels, unless it is not what `sha` built."""
    run("docker", "pull", image)
    info = json.loads(run("docker", "image", "inspect", image, capture=True))[0]
    labels = info["Config"].get("Labels") or {}
    if info["Architecture"] != "amd64" or labels.get("com.overleaf.ce.revision") != sha:
        raise RuntimeError("image architecture or source revision does not match")
    if signed:
        # What was pulled, whatever the tag points to by now
        digest = next((d.split("@", 1)[1] for d in info.get("RepoDigests") or []
                       if d.startswith(IMAGE + "@")), None)
        if not digest:
            raise RuntimeError("pulled image has no registry digest for " + IMAGE)
        verify_signature(digest)
    return labels


def pull_git_if_ready(image, sha, commit, git):
    """Pull and verify the `-git` image unless waiting on CI or a poll gate."""
    if not commit and subprocess.run(["docker", "manifest", "inspect", image + "-git"],
                                     stdout=subprocess.DEVNULL).returncode:
        print("waiting for the checked Git image of " + sha, flush=True)
        return False
    pull(image + "-git", sha, signed=not commit or bool(git))
    if held(commit) or outside_hours(commit, sha) or too_many_people(commit, sha):
        return False  # it changed while the Git image was fetched
    return True


def deploy(commit=None, git=None):
    """Install `commit`, or the head of staging.

    With `git` True or False, start or stop Git access with the version that
    is installed. Otherwise it stays as it was last set.
    """
    STATE.mkdir(parents=True, exist_ok=True)
    with (STATE / "lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if not commit and git is None:
                print("another deployment is running", flush=True)
                return
            print("waiting for the running deployment to finish", flush=True)
            fcntl.flock(lock, fcntl.LOCK_EX)
        clear_completed_attempt()
        install_committed_deployer()
        for left in STATE.glob("source-*"):  # of an attempt that was cut off
            shutil.rmtree(left, ignore_errors=True)
        if git is not None:
            commit = deployed_commit(env(COMPOSE / ".env"))
            if not commit:
                raise RuntimeError("no version is deployed yet; install a version before changing Git access")
        if held(commit):
            recover_cut_off_attempt()
            return
        try:
            sha = commit or run("git", "ls-remote", REPO, "refs/heads/staging", capture=True).split()[0]
            if not re.fullmatch(r"[0-9a-f]{40}", sha):
                raise ValueError("a full commit SHA is required")
            image = IMAGE + ":" + sha
            current = env(COMPOSE / ".env")
            git_on = (STATE / "git-access").exists() if git is None else git
            installed = is_installed(current, image, sha)
            if installed and reads_git_file(current) == git_on and not (STATE / "attempt.json").exists():
                wait_ready(image)
                if git is False and (STATE / "git-access").exists():
                    (STATE / "git-access").unlink(missing_ok=True)
                    print("Git access is off", flush=True)
                print("already running " + sha, flush=True)
                return
            if outside_hours(commit, sha):
                recover_cut_off_attempt()
                return
            # An unpublished commit is still being checked by GitHub Actions.
            published = subprocess.run(["docker", "manifest", "inspect", image], stdout=subprocess.DEVNULL)
            if published.returncode:
                if commit:
                    raise RuntimeError("candidate image has not been published")
                print("waiting for the checked image of " + sha, flush=True)
                recover_cut_off_attempt()
                return
            if too_many_people(commit, sha):
                recover_cut_off_attempt()
                return
            if shutil.disk_usage(ROOT).free < 15 * 1024**3:
                raise RuntimeError("less than 15 GiB free; deployment refused")
            labels = pull(image, sha, signed=not commit)
            base = labels.get("org.iitmandi.compile-image", "")
            if not (base.startswith("ghcr.io/acadsecy/iitmandi-latex-server-base:")
                    or base.startswith("ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:")):
                raise RuntimeError("unexpected compile image")
            run("docker", "pull", base)
        except Exception:
            recover_cut_off_attempt(quiet=True)
            raise
        with tempfile.TemporaryDirectory(prefix="source-", dir=STATE) as work:
            try:
                checkout = Path(work) / "source"
                run("git", "init", "-q", str(checkout))
                run("git", "-C", str(checkout), "fetch", "--depth=1", REPO, sha)
                run("git", "-C", str(checkout), "checkout", "--detach", "FETCH_HEAD")
                if held(commit) or outside_hours(commit, sha) or too_many_people(commit, sha):
                    recover_cut_off_attempt()
                    return  # it changed while the images or the source were fetched
                source = checkout / "deploy/server"
                if not (source / "docker-compose.yml").is_file():
                    raise RuntimeError("commit has no server deployment configuration")
                if git_on and not (source / GIT_FILE).is_file():
                    if git:
                        raise RuntimeError("the installed version has no Git access")
                    print("this version has no Git access, so it is off until a newer one is installed", flush=True)
                    git_on = False
                    if installed and reads_git_file(current) == git_on and not (STATE / "attempt.json").exists():
                        return
                git_pulled = False
                if git_on:
                    if not pull_git_if_ready(image, sha, commit, git):
                        recover_cut_off_attempt()
                        return
                    git_pulled = True
                compile_name = env(source / "server.env")["TEX_LIVE_DOCKER_IMAGE"]
                previous_base = inspect_image_id(compile_name)
                cut_off = undo_cut_off_attempt()
                if cut_off:
                    current = env(COMPOSE / ".env")
                    installed = is_installed(current, image, sha)
                    if isinstance(cut_off.get("compile_image"), str):
                        previous_base = cut_off["compile_image"]
                    if git is None and isinstance(cut_off.get("git_access"), bool):
                        git_on = cut_off["git_access"]
                        if git_on and not git_pulled:
                            if not (source / GIT_FILE).is_file():
                                git_on = False
                            elif not pull_git_if_ready(image, sha, commit, git):
                                recover_cut_off_attempt()
                                return
                backup = Path(tempfile.mkdtemp(prefix=time.strftime("before-%Y%m%d-%H%M%S-"),
                                               dir=STATE)) / "compose"
                shutil.copytree(COMPOSE, backup)
                sync_configuration_copy(backup)
                protected = {backup.parent}
                if cut_off:
                    protected.add(Path(cut_off["config_backup"]).parent)
                prune_config_copies(protected)
                if not installed:
                    copy_atomic(source / "deploy.py", backup.parent / "next-deploy.py")
                old_image = cut_off["previous_image"] if cut_off else current.get("LATEX_IMAGE")
                if old_image == image and not installed:
                    # A first install names the candidate in .env so that mongo, redis and
                    # ldap can start; there is no earlier image to fall back to.
                    old_image = None
                elif old_image and not inspect_image_id(old_image):
                    old_image = None
                tagged = False
                tag_attempted = False
                activation_attempted = False
                attempt_record = {
                    "commit": sha, "config_backup": str(backup), "previous_image": old_image,
                    "compile_image": previous_base, "compile_image_name": compile_name,
                }
                if git is not None:
                    attempt_record["git_access"] = (STATE / "git-access").exists()
                write_atomic(STATE / "attempt.json", json.dumps(attempt_record) + "\n")
            except Exception:
                recover_cut_off_attempt(quiet=True)
                raise
            try:
                for name in MANAGED_FILES:
                    if name == GIT_FILE and not (source / name).is_file():
                        (COMPOSE / name).unlink(missing_ok=True)
                    else:
                        # MongoDB runs its init script as user 999 on an empty data
                        # directory; the checkout is 0600 under UMask=0077.
                        mode = 0o644 if name == "mongodb-init-replica-set.js" else None
                        copy_atomic(source / name, COMPOSE / name, mode=mode)
                current["LATEX_IMAGE"] = image
                use_git_file(current, git_on)
                write_atomic(COMPOSE / ".env", "".join(f"{k}={v}\n" for k, v in current.items()), mode=0o600)
                tag_attempted = True
                run("docker", "tag", base, compile_name)
                tagged = True
                compose("config", "--quiet")
                if not old_image:
                    attempt_record["activating"] = True
                    write_atomic(STATE / "attempt.json", json.dumps(attempt_record) + "\n")
                activation_attempted = True
                save_app_logs("update")
                compose("up", "-d", "--remove-orphans")
                wait_ready(image)
                if git_on:
                    wait_git()
            except Exception:
                print("deployment failed; restoring previous configuration and image", flush=True)
                if not old_image and activation_attempted:
                    stop_first_install(current, attempt_record)
                restore_configuration(backup)
                if tag_attempted:
                    if previous_base:
                        run("docker", "tag", previous_base, compile_name)
                    elif tagged or inspect_image_id(compile_name):
                        run("docker", "image", "rm", compile_name)
                if old_image:
                    save_app_logs("rollback")
                    compose("up", "-d", "--remove-orphans")
                    wait_ready(old_image)
                    if reads_git_file(env(backup / ".env")):
                        wait_git()
                (STATE / "attempt.json").unlink(missing_ok=True)
                raise
            if git is not None:
                if git:
                    (STATE / "git-access").touch()
                else:
                    (STATE / "git-access").unlink(missing_ok=True)
                print("Git access is " + ("on" if git else "off"), flush=True)
            if installed:  # keep the version and the copy to go back to
                (STATE / "attempt.json").unlink(missing_ok=True)
                copy_atomic(source / "deploy.py", ROOT / "deploy.py")
                return
            write_atomic(STATE / "last-success.json", json.dumps({
                "commit": sha, "image": image, "previous_image": old_image,
                "config_backup": str(backup), "at": time.time(),
            }, indent=2) + "\n")
            write_atomic(STATE / "deployed-commit", sha + "\n")
            (STATE / "attempt.json").unlink(missing_ok=True)
            install_committed_deployer()
            print("live: " + sha, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--commit", help="explicitly deploy a tested full commit SHA")
    action.add_argument("--hold", metavar="REASON", help="stop following staging until --resume")
    action.add_argument("--resume", action="store_true", help="follow staging again")
    action.add_argument("--hours", metavar="HH:MM-HH:MM",
                        help='install staging only between these times in India; "any" for no limit')
    action.add_argument("--fewer-than", metavar="PEOPLE",
                        help='install staging only while fewer than this many people have a project open; '
                             '"any" for no limit')
    action.add_argument("--git", choices=("on", "off"), help="start or stop Git access with the installed version")
    args = parser.parse_args()
    if args.hold is not None:
        hold(args.hold)
    elif args.resume:
        resume()
    elif args.hours is not None:
        try:
            set_hours(args.hours)
        except ValueError as error:
            parser.error(str(error))
    elif args.fewer_than is not None:
        try:
            set_fewer_than(args.fewer_than)
        except ValueError as error:
            parser.error(str(error))
    elif args.git is not None:
        deploy(git=args.git == "on")
    else:
        deploy(args.commit)
