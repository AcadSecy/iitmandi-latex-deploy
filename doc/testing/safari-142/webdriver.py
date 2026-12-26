"""A small WebDriver client (standard library only) and the bookkeeping of the
Safari checks: steps with a result, a screenshot of each, and a summary."""

import base64
import http.cookiejar
import io
import json
import os
import re
import time
import traceback
import urllib.error
import urllib.request
import zipfile

ELEMENT = "element-6066-11e4-a52e-4f735466cecf"


class DriverError(Exception):
    pass


class Element:
    def __init__(self, driver, ref):
        self.driver, self.ref = driver, ref

    def click(self):
        self.driver.call("POST", f"/element/{self.ref}/click", {})

    def type(self, text):
        self.driver.call("POST", f"/element/{self.ref}/value", {"text": text, "value": list(text)})

    def attribute(self, name):
        return self.driver.call("GET", f"/element/{self.ref}/attribute/{name}")

    def rect(self):
        return self.driver.call("GET", f"/element/{self.ref}/rect")


class Driver:
    def __init__(self, url, capabilities, timeout=120, session_timeout=900):
        self.url, self.timeout, self.session = url.rstrip("/"), timeout, None
        value = self.call("POST", "/session", {"capabilities": {"alwaysMatch": capabilities}}, timeout=session_timeout)
        if not isinstance(value, dict) or not isinstance(value.get("sessionId"), str) or not value["sessionId"] or not isinstance(value.get("capabilities"), dict):
            raise DriverError(f"POST /session: bad session response: {str(value)[:300]}")
        self.session, self.capabilities = value["sessionId"], value["capabilities"]

    def call(self, method, path, body=None, timeout=None):
        url = self.url + (f"/session/{self.session}" if self.session else "") + path
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=self.timeout if timeout is None else timeout) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            text = e.read().decode(errors="replace")
            try:
                value = json.loads(text)["value"]
                text = f"{value.get('error')}: {value.get('message')}"
            except (ValueError, KeyError, AttributeError, TypeError):
                pass
            raise DriverError(f"{method} {path}: {text[:600]}") from None
        try:
            payload = json.loads(raw)
            return payload["value"]
        except (ValueError, KeyError, TypeError):
            raise DriverError(f"{method} {path}: bad response: {raw.decode(errors='replace')[:300]}") from None

    def go(self, url):
        self.call("POST", "/url", {"url": url})

    def address(self):
        return self.call("GET", "/url")

    def js(self, script, *args):
        return self.call("POST", "/execute/sync", {"script": script, "args": list(args)})

    def all(self, using, value):
        found = self.call("POST", "/elements", {"using": using, "value": value})
        return [Element(self, list(f.values())[0]) for f in found]

    def shot(self, path):
        with open(path, "wb") as f:
            f.write(base64.b64decode(self.call("GET", "/screenshot")))

    def actions(self, *sources):
        self.call("POST", "/actions", {"actions": list(sources)})

    def quit(self):
        self.call("DELETE", "")


def wait(what, check, seconds=30, every=0.5):
    """The first true answer of check(); an error that says what was awaited."""
    end, last = time.time() + seconds, None
    while time.time() < end:
        try:
            answer = check()
            if answer:
                return answer
        except (DriverError, urllib.error.URLError, OSError) as e:
            last = e
        time.sleep(every)
    raise AssertionError(f"waited {seconds} s for {what}" + (f" (last error: {last})" if last else ""))


class Portal:
    """The same account over plain HTTP: what the server itself has stored."""

    def __init__(self, base, email, password):
        self.base = base
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        page = self.get("/login")[1].decode()
        token = re.search(r'name="ol-csrfToken" content="([^"]+)"', page).group(1)
        body = json.dumps({"_csrf": token, "email": email, "password": password}).encode()
        request = urllib.request.Request(base + "/login", data=body, headers={
            "Content-Type": "application/json", "Accept": "application/json", "X-Csrf-Token": token})
        with self.opener.open(request, timeout=60) as r:
            assert b"redir" in r.read(), "the test account could not sign in over HTTP"

    def get(self, path):
        with self.opener.open(self.base + path, timeout=60) as r:
            return r.status, r.read()

    def new_project(self, name):
        token = re.search(r'name="ol-csrfToken" content="([^"]+)"', self.get("/project")[1].decode()).group(1)
        body = json.dumps({"_csrf": token, "projectName": name, "template": "none"}).encode()
        request = urllib.request.Request(self.base + "/project/new", data=body, headers={
            "Content-Type": "application/json", "Accept": "application/json", "X-Csrf-Token": token})
        with self.opener.open(request, timeout=60) as r:
            return json.loads(r.read())["project_id"]

    def source(self, project):
        """main.tex as the server gives it in the project's zip file."""
        data = self.get(f"/project/{project}/download/zip")[1]
        return zipfile.ZipFile(io.BytesIO(data)).read("main.tex").decode()


class Checks:
    def __init__(self, out, shoot):
        self.out, self.shoot, self.steps, self.shots = out, shoot, [], 0
        os.makedirs(out, exist_ok=True)

    def shot(self, name):
        self.shots += 1
        path = os.path.join(self.out, f"{self.shots:02d}-{name}.png")
        try:
            self.shoot(path)
        except Exception as e:  # a missing picture is not a failed step
            print(f"     no screenshot {name}: {e}", flush=True)

    def step(self, name, run, needed=False):
        started = time.time()
        try:
            detail, result = run(), "PASS"
        except Exception as e:
            result, detail = "FAIL", f"{type(e).__name__}: {e}"
            if not isinstance(e, (AssertionError, DriverError)):
                traceback.print_exc()
        self.steps.append({"step": name, "result": result, "detail": str(detail or ""), "seconds": round(time.time() - started, 1)})
        print(f"{result} {name} ({self.steps[-1]['seconds']} s) {detail or ''}", flush=True)
        self.shot(re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:50])
        return result == "PASS"

    def finish(self, about):
        failed = [s for s in self.steps if s["result"] != "PASS"]
        with open(os.path.join(self.out, "result.json"), "w", encoding="utf-8") as f:
            json.dump({"about": about, "steps": self.steps}, f, indent=2, ensure_ascii=False)
        lines = [f"### {about.get('title')}", ""] + [f"- {k}: {v}" for k, v in about.items() if k != "title"]
        lines += ["", "| Step | Result | Seen |", "| --- | --- | --- |"]
        lines += [f"| {s['step']} | {s['result']} | {s['detail'][:300].replace('|', '/').replace(chr(10), ' ')} |" for s in self.steps]
        text = "\n".join(lines) + "\n"
        with open(os.path.join(self.out, "summary.md"), "w", encoding="utf-8") as f:
            f.write(text)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
                f.write(text + "\n")
        print(text, flush=True)
        return 1 if failed or not self.steps else 0
