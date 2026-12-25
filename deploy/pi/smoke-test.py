#!/usr/bin/env python3
"""Use the platform the way a person does: log in, make a project from the example, compile it and
download the PDF. Then check the sandbox: upload a project whose document looks for files that only the
app container has, compile it, and read the log. Where Word import is on, import a Word file; where it is
off, check that its address is gone. CI runs this against every image before publishing it; on the Pi it
checks a deploy.

    python3 smoke-test.py http://127.0.0.1:8095 EMAIL PASSWORD [LDAP-USER LDAP-PASSWORD [REFUSED-USER PASSWORD]]

With an LDAP user, it also logs in as them by username, checks that a wrong password is refused, and that
a user who is in the directory but not on the allowlist is refused too. Standard library only. Leaves its projects behind in the account ("Smoke test" and the probes).

With LONG_THESIS=FOLDER, the thesis template as assemble.mjs writes it, it also makes a thesis of more than
126 pages from it and compiles that in full and one chapter of it alone (#3, #7).
"""
import http.cookiejar
import io
import json
import os
import pathlib
import random
import re
import secrets
import sys
import time
import urllib.error
import urllib.request
import zipfile

base, email, password = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
csrf = None

# Files that exist in the app container but not in a compile container. A sandboxed compile must not see
# them; without the sandbox TeX would find both.
PROBE = r"""\documentclass{article}
\begin{document}
\IfFileExists{/etc/overleaf/settings.js}{\typeout{SANDBOX-LEAK app settings}}{\typeout{SANDBOX-OK app settings}}
\IfFileExists{/overleaf/services/web/package.json}{\typeout{SANDBOX-LEAK app code}}{\typeout{SANDBOX-OK app code}}
Sandbox probe.
\end{document}
"""

# Has what the exports to Word, HTML and Markdown add to pandoc: a drawing, a
# labelled equation and references to both (services/clsi/pandoc)
EXPORT = r"""\documentclass{article}
\usepackage{amsmath,tikz}
\begin{document}
\section{Start}
\begin{equation} a = b \label{e} \end{equation}
\begin{figure}\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}\caption{A drawing}\label{f}\end{figure}
Equation \eqref{e}, Figure \ref{f} and \cite{k}.
\begin{thebibliography}{1}\bibitem{k} A book.\end{thebibliography}
\end{document}
"""

# What a document leaves in its directory must not reach out of it. The first compile leaves links named
# like a project file and like a file the service writes; the second must find a plain file again. It also
# tries to write a file that is too large, and to a place outside of its directory, and reads the limits it
# runs with. state.tex is made once per compile, however often TeX runs.
LEFTOVERS = r"""\documentclass{article}
\begin{document}
\immediate\write18{sh probe.sh}
\input{state}
Leftovers probe.
\end{document}
"""
LEFTOVERS_SH = r"""[ -f state.tex ] && exit 0
report() { if eval "$1"; then r=OK; else r=BAD; fi; printf '%s\n' "\\typeout{PROBE-$r $2}" >> state.tmp; }
report '[ ! -L notes.txt ] && [ -f notes.txt ]' 'plain file'
report '[ ! -L output.chapter ]' 'no old link'
head -c 700000000 /dev/zero > large.bin 2> /dev/null
report '[ "$(stat -c %s large.bin)" -le 536870912 ]' 'file size'
rm -f large.bin notes.txt
report '! touch /usr/local/probe 2> /dev/null' 'read only'
report '[ "$(date +%z)" = +0530 ]' 'time in India'
# The limits in COMPILE_GROUP_DOCKER_CONFIGS, for cgroup v2 or v1
limit() { cat "/sys/fs/cgroup/$1" "/sys/fs/cgroup/$2" 2> /dev/null | head -n 1; }
report '[ "$(limit memory.max memory/memory.limit_in_bytes)" -le 1610612736 ]' 'memory limit'
report '[ "$(limit pids.max pids/pids.max)" -le 256 ]' 'process limit'
report 'grep -qE "^[^ ]+ / [^ ]+ ro[ ,]" /proc/mounts' 'read only system'
ln -s /var/lib/overleaf/data/leftovers-probe notes.txt
ln -s /var/lib/overleaf/data/leftovers-probe output.chapter
mv state.tmp state.tex
"""
# Fills its directory past the limit, then waits to be stopped. Random bytes, because a file system that
# compresses, as the Institute server's does, needs no space for zeros.
FILL = r"""\documentclass{article}
\begin{document}
\immediate\write18{for i in 1 2 3; do head -c 450000000 /dev/urandom > fill$i.bin; done; sleep 60}
Fill probe.
\end{document}
"""


def call(method, path, body=None, timeout=60, files=None):
    headers = {"Accept": "application/json"}
    data = None
    if files is not None:  # multipart: form fields in body, files as {field: (filename, bytes)}
        boundary = secrets.token_hex(16)
        parts = []
        for k, v in (body or {}).items():
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        for k, (fname, content) in files.items():
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"; filename="{fname}"\r\n'
                         f'Content-Type: application/zip\r\n\r\n'.encode() + content + b"\r\n")
        data = b"".join(parts) + f"--{boundary}--\r\n".encode()
        headers.update({"Content-Type": f"multipart/form-data; boundary={boundary}", "X-Csrf-Token": csrf})
    elif body is not None:
        data = json.dumps({**body, "_csrf": csrf}).encode()
        headers.update({"Content-Type": "application/json", "X-Csrf-Token": csrf})
    req = urllib.request.Request(base + path, data=data, method=method, headers=headers)
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def step(name, ok, detail=""):
    print(("ok   " if ok else "FAIL ") + name + (f": {detail}" if detail and not ok else ""), flush=True)
    if not ok:
        sys.exit(1)


def compile_any(project):
    """Compile, whatever comes of it: (the answer, its files by name)."""
    for _ in range(5):
        code, body = call("POST", f"/project/{project}/compile?auto_compile=false",
                          {"check": "silent", "draft": False, "incrementalCompilesEnabled": True, "stopOnFirstError": False},
                          timeout=600)
        result = json.loads(body) if code == 200 else {"status": f"HTTP {code} {body[:300]!r}"}
        if result.get("status") != "too-recently-compiled":
            break
        time.sleep(1)  # a project compiles once a second at most, and a small one is done sooner
    return result, {f.get("path"): f for f in result.get("outputFiles", [])}


def upload_project(name, files):
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as z:
        for path, content in files.items():
            z.writestr(path, content)
    code, body = call("POST", "/project/new/upload", {"name": f"{name}.zip"},
                      files={"qqfile": (f"{name}.zip", archive.getvalue())})
    step(f"upload the {name.lower()}", code == 200 and b"project_id" in body, f"HTTP {code} {body[:200]!r}")
    return json.loads(body)["project_id"]


def compile_project(project):
    code, body = call("POST", f"/project/{project}/compile?auto_compile=false",
                      {"check": "silent", "draft": False, "incrementalCompilesEnabled": True, "stopOnFirstError": False},
                      timeout=600)
    result = json.loads(body) if code == 200 else {}
    step("compile", result.get("status") == "success", f"HTTP {code} {body[:300]!r}")
    compile_project.last = result
    return {f.get("path"): f for f in result.get("outputFiles", [])}


code, page = call("GET", "/login")
m = re.search(rb'name="ol-csrfToken" content="([^"]+)"', page)
step("login page", code == 200 and m is not None, f"HTTP {code}")
csrf = m.group(1).decode()

code, body = call("POST", "/login", {"email": email, "password": password})
step("log in", code == 200 and b"redir" in body, f"HTTP {code} {body[:200]!r}")
code, page = call("GET", "/project")
m = re.search(rb'name="ol-csrfToken" content="([^"]+)"', page)
step("project list", code == 200 and m is not None, f"HTTP {code}")
csrf = m.group(1).decode()

# The styles and scripts are most of what a first visit downloads
plain = []
for asset in set(re.findall(rb'(?:src|href)="(/(?:js|stylesheets)/[^"]+\.(?:js|css))"', page)):
    req = urllib.request.Request(base + asset.decode(), headers={"Accept-Encoding": "gzip"})
    with opener.open(req, timeout=60) as r:
        if r.headers.get("Content-Encoding") != "gzip" and len(r.read()) > 1000:
            plain.append(asset.decode())
step("styles and scripts are sent compressed", not plain, ", ".join(plain[:3]))

code, body = call("POST", "/project/new", {"projectName": f"Smoke test {time.strftime('%Y-%m-%d %H:%M')}", "template": "example"})
step("new project from the example", code == 200 and b"project_id" in body, f"HTTP {code} {body[:200]!r}")
project = json.loads(body)["project_id"]

started = time.time()
outputs = compile_project(project)
step("compile made a PDF", "output.pdf" in outputs, ", ".join(outputs))
code, data = call("GET", outputs["output.pdf"]["url"])
step(f"download the PDF ({int(time.time() - started)} s)", code == 200 and data.startswith(b"%PDF"), f"HTTP {code}")
print(f"example project {project}, {len(data) // 1024} KB PDF")
pdf_url = outputs["output.pdf"]["url"]


def get_as(op, url, headers=None):
    try:
        with op.open(urllib.request.Request(base + url, headers=headers or {}), timeout=60) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


code, part = get_as(opener, pdf_url, {"Range": "bytes=0-99"})
step("a part of the PDF, as the viewer asks for it", code == 206 and part.startswith(b"%PDF") and len(part) == 100, f"HTTP {code}")
code, data = get_as(urllib.request.build_opener(), pdf_url)
step("the PDF is refused without a login", code in (401, 403) and b"%PDF" not in data, f"HTTP {code}")
archive_url = (compile_project.last.get("outputFilesArchive") or {}).get("url")
code, data = call("GET", archive_url) if archive_url else (0, b"")
step("download the PDF and logs as a zip", code == 200 and data[:2] == b"PK", f"HTTP {code}, url {archive_url}")

archive = io.BytesIO()
with zipfile.ZipFile(archive, "w") as z:
    z.writestr("main.tex", PROBE)
code, body = call("POST", "/project/new/upload", {"name": "Sandbox probe.zip"},
                  files={"qqfile": ("Sandbox probe.zip", archive.getvalue())})
step("upload the sandbox probe", code == 200 and b"project_id" in body, f"HTTP {code} {body[:200]!r}")
outputs = compile_project(json.loads(body)["project_id"])
code, log = call("GET", outputs.get("output.log", {}).get("url", "/missing"))
found = re.findall(rb"SANDBOX-(OK|LEAK) ([a-z ]+)", log)
step("the compile ran in the sandbox: it cannot see the app's settings or code",
     code == 200 and len(found) == 2 and all(r == b"OK" for r, _ in found),
     ", ".join(f"{r.decode()} {w.decode()}" for r, w in found) or f"HTTP {code}, no probe lines in the log")

# A document that needs XeLaTeX, in a project left on the default pdfLaTeX, compiles all the same
archive = io.BytesIO()
with zipfile.ZipFile(archive, "w") as z:
    z.writestr("main.tex", "\\documentclass{article}\n\\usepackage{fontspec}\n\\begin{document}\nUnicode: नमस्ते\n\\end{document}\n")
code, body = call("POST", "/project/new/upload", {"name": "Engine check.zip"},
                  files={"qqfile": ("Engine check.zip", archive.getvalue())})
step("upload a document that loads fontspec", code == 200 and b"project_id" in body, f"HTTP {code} {body[:200]!r}")
code, body = call("POST", f"/project/{json.loads(body)['project_id']}/compile?auto_compile=false",
                  {"check": "silent", "draft": False, "incrementalCompilesEnabled": True, "stopOnFirstError": False},
                  timeout=600)
result = json.loads(body) if code == 200 else {}
step("it compiles with XeLaTeX on its own, and the editor is told",
     result.get("status") == "success" and (result.get("engineSwitch") or {}).get("to") == "xelatex",
     f"status {result.get('status')}, engineSwitch {result.get('engineSwitch')}")

# LuaLaTeX keeps a cache in memory (/var/lib/overleaf/tmp), which is empty again when the project's container
# starts for the next compile. It must be able to write there each time, or the fonts do not load.
project = upload_project("LuaLaTeX check", {"main.tex": "% !TeX program = lualatex\n\\documentclass{article}\n"
                                           "\\usepackage{fontspec}\n\\begin{document}\nHello\\directlua{}\n\\end{document}\n"})
for turn in ("first", "second"):
    started = time.time()
    result, outputs = compile_any(project)
    code, log = call("GET", outputs.get("output.log", {}).get("url", "/missing"))
    step(f"LuaLaTeX loads its fonts, {turn} compile ({int(time.time() - started)} s)",
         result.get("status") == "success" and b"LuaHBTeX" in log and b"\n! " not in log,
         f"status {result.get('status')}, log {log[-600:]!r}")


# The exports: made in the sandbox as a compile is, and read back here
project = upload_project("Export probe", {"main.tex": EXPORT})
for kind, member, texts in (("docx", "word/document.xml", [b"Figure 1: A drawing", b"References"]),
                            ("html", "main.html", [b"Figure 1: A drawing", b"<math"]),
                            ("markdown", "main.md", [b"Figure 1: A drawing", b"# 1 Start"])):
    code, body = call("GET", f"/project/{project}/download/conversion/{kind}?responseFormat=json", timeout=120)
    code, data = call("GET", json.loads(body)["downloadUrl"]) if code == 200 else (code, body)
    files = zipfile.ZipFile(io.BytesIO(data)) if data[:2] == b"PK" else None
    text = files.read(member) if files else b""
    pictures = [n for n in files.namelist() if n.endswith(".png")] if files else []
    step(f"export as {kind}, with a drawing and an equation", all(t in text for t in texts) and pictures,
         f"HTTP {code}, {len(data)} bytes, pictures {pictures}, {data[:200] if not files else ''}")


# Links that a document leaves, its file sizes, and where it can write
project = upload_project("Leftovers probe", {"main.tex": LEFTOVERS, "probe.sh": LEFTOVERS_SH, "notes.txt": "plain\n"})
for turn in ("first", "second"):
    result, outputs = compile_any(project)
    code, log = call("GET", outputs.get("output.log", {}).get("url", "/missing"))
    found = re.findall(rb"PROBE-(OK|BAD) ([a-z ]+)", log)
    step(f"what a document leaves behind stays harmless, {turn} compile",
         result.get("status") == "success" and len(found) == 8 and all(r == b"OK" for r, _ in found),
         f"status {result.get('status')}, " + (", ".join(f"{r.decode()} {w.decode()}" for r, w in found) or f"HTTP {code}, no probe lines"))

started = time.time()
result, outputs = compile_any(upload_project("Fill probe", {"main.tex": FILL}))
code, log = call("GET", outputs.get("output.log", {}).get("url", "/missing"))
step(f"a compile that fills the disk is stopped ({int(time.time() - started)} s), and the log says why",
     result.get("status") == "failure" and b"its files took more than 1024 MB" in log and set(outputs) == {"output.log"}
     and time.time() - started < 50, f"status {result.get('status')}, files {sorted(outputs)}, log {log[-300:]!r}")


# Word import: a .docx becomes a project that compiles, but only after the review; a file that is no Word
# file is refused with a reason. Without ENABLE_WORD_IMPORT there is no such route.
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
WORD = f"""<?xml version="1.0" encoding="UTF-8"?><w:document {W} xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>
<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>Smoke heading</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Fees &amp; dues: 100% of </w:t></w:r><m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath></w:p>
<w:tbl><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>
<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Both columns</w:t></w:r></w:p></w:tc></w:tr>
<w:tr><w:tc><w:p><w:r><w:t>Left</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Right</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:t>सूचना: परीक्षा कार्यक्रम</w:t></w:r></w:p>
<w:sectPr/></w:body></w:document>"""
WORD_PARTS = {
    "[Content_Types].xml": """<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>""",
    "_rels/.rels": """<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>""",
    "word/document.xml": WORD,
}


def import_word(content):
    return call("POST", "/word-import", {"name": "Smoke notice.docx"}, timeout=180,
                files={"qqfile": ("Smoke notice.docx", content)})


if b"&quot;wordImport&quot;:true" in page:
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as z:
        for path, content in WORD_PARTS.items():
            z.writestr(path, content)
    code, body = import_word(archive.getvalue())
    review = json.loads(body).get("import", {}) if code == 200 else {}
    step("a Word file is converted and shown for review", bool(review.get("id")), f"HTTP {code} {body[:300]!r}")
    code, body = call("POST", f"/word-import/{review['id']}/project", {"name": "Smoke notice"})
    step("the reviewed Word file becomes a project", code == 200 and b"project_id" in body, f"HTTP {code} {body[:200]!r}")
    imported = json.loads(body)["project_id"]
    result, outputs = compile_any(imported)
    code, log = call("GET", outputs.get("output.log", {}).get("url", "/missing"))
    step("it compiles without errors", result.get("status") == "success" and "output.pdf" in outputs and b"\n! " not in log,
         f"status {result.get('status')}, log {log[-300:]!r}")
    code, body = call("GET", f"/project/{imported}/download/zip")
    source = zipfile.ZipFile(io.BytesIO(body)).read("main.tex").decode() if code == 200 else ""
    wanted = ["section{Smoke heading}", r"Fees \& dues: 100\%", "x^{2}", r"\multicolumn{2}", "परीक्षा"]
    step("heading, text, equation, merged cells and Hindi are in the LaTeX", all(w in source for w in wanted),
         ", ".join(w for w in wanted if w not in source) + " missing")
    code, body = call("POST", f"/word-import/{review['id']}/project", {"name": "Again"})
    step("a review makes one project only", code == 404, f"HTTP {code} {body[:200]!r}")
    code, body = import_word(b"This is no Word file")
    step("a file that is no Word file is refused", code == 422 and b'"error":"not-word"' in body, f"HTTP {code} {body[:300]!r}")
else:
    code, body = import_word(b"off")
    step("Word import is off, and so is its address", code == 404, f"HTTP {code} {body[:200]!r}")


def long_thesis(folder):
    """The files of the thesis template with nine long chapters: text, equations, tables, plots, citations."""
    pick = random.Random(7)
    words = ("slope rain sample method result model error value field water sensor layer signal frame load force "
             "energy method network graph matrix vector sequence surface angle region boundary measure change").split()
    files = {str(p.relative_to(folder)): p.read_bytes() for p in pathlib.Path(folder).rglob("*") if p.is_file()}
    keys = re.findall(r"^@\w+\{([^,\s]+)", files["references.bib"].decode(), re.M)

    def text(sentences):
        return " ".join(" ".join(pick.choices(words, k=pick.randint(8, 18))).capitalize() + "." for _ in range(sentences))

    names = [f"part-{n}" for n in range(1, 10)]
    for n, name in enumerate(names, 1):
        out = [f"\\chapter{{Study number {n}}}\\label{{ch:{n}}}"]
        for s in range(1, 9):
            out += [f"\\section{{Section {n}.{s}: {' '.join(pick.choices(words, k=3))}}}", text(14),
                    f"See \\cite{{{pick.choice(keys)}}}, equation~\\eqref{{eq:{n}-{s}}} and Chapter~\\ref{{ch:{n % 9 + 1}}}.",
                    f"\\begin{{equation}}\\label{{eq:{n}-{s}}} F_{{{s}}}(x) = \\int_0^{{x}} \\frac{{\\sin({s}t)}}{{t+{n}}}\\,dt "
                    f"+ \\sum_{{k=1}}^{{{s}}} a_k x^k \\end{{equation}}", text(12)]
            if s % 2:
                points = " ".join(f"({x},{pick.uniform(0, 9):.2f})" for x in range(40))
                out.append("\\begin{figure}\\centering\\begin{tikzpicture}\\begin{axis}[width=0.8\\linewidth,height=6cm,"
                           f"xlabel=Time,ylabel=Value]\\addplot coordinates {{{points}}};\\end{{axis}}\\end{{tikzpicture}}"
                           f"\\caption{{Series {n}.{s}}}\\end{{figure}}")
            else:
                rows = "".join(f"{r} & {pick.uniform(0, 9):.3f} & {pick.uniform(0, 9):.3f} \\\\ " for r in range(1, 13))
                out.append("\\begin{table}\\centering\\caption{Values " f"{n}.{s}" "}\\begin{tabular}{rrr}\\toprule Run & First & "
                           "Second \\\\ \\midrule " + rows + "\\bottomrule\\end{tabular}\\end{table}")
            out.append(text(16))
        files[f"chapters/{name}.tex"] = "\n\n".join(out).encode()
    main, last = files["main.tex"].decode(), "\\include{chapters/conclusion}\n"
    assert last in main
    main = main.replace(last, "".join(f"\\include{{chapters/{name}}}\n" for name in names) + last)
    files["main.tex"] = main.replace("\\usepackage{memoize}", "\\usepackage{pgfplots}\\pgfplotsset{compat=1.18}\n\\usepackage{memoize}", 1).encode()
    files.pop("template.json", None)
    return files, "chapters/" + names[4]


def compile_thesis(project, only=None):
    """(pages, seconds) of a compile; without a complete PDF the check ends here."""
    started = time.time()
    code, body = call("POST", f"/project/{project}/compile?auto_compile=false",
                      {"check": "silent", "draft": False, "incrementalCompilesEnabled": True, "stopOnFirstError": False,
                       **({"includeOnly": only} if only else {})}, timeout=600)
    seconds = time.time() - started
    result = json.loads(body) if code == 200 else {}
    outputs = {f.get("path"): f for f in result.get("outputFiles", [])}
    log = call("GET", outputs["output.log"]["url"])[1].decode("utf-8", "replace") if "output.log" in outputs else ""
    written = re.search(r"Output written on \S+ \((\d+) pages", log.replace("\n", ""))
    step(f"a long thesis compiles{' one chapter' if only else ' in full'}",
         result.get("status") == "success" and "output.pdf" in outputs and written is not None,
         f"HTTP {code} {body[:200]!r}\n{log[-1500:]}")
    return int(written.group(1)), seconds


# A thesis of the size that students hand in, within the limits of the server
if os.environ.get("LONG_THESIS"):
    files, chapter = long_thesis(os.environ["LONG_THESIS"])
    thesis = upload_project("Long thesis", files)
    pages, seconds = compile_thesis(thesis)
    step(f"it has {pages} pages and took {seconds:.0f} s", pages >= 126 and seconds < 120, "wanted: 126 pages in 120 s")
    time.sleep(2)  # a project compiles once a second at most
    part, seconds = compile_thesis(thesis, chapter)
    step(f"one chapter has {part} pages and took {seconds:.0f} s", part < pages / 2 and seconds < 60, "wanted: fewer pages")


def fresh_login(user, pw):
    """Log in with a new session, as someone else would: (logged in, HTTP code)."""
    global someone_else
    op = someone_else = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    page = op.open(base + "/login", timeout=60).read()
    token = re.search(rb'name="ol-csrfToken" content="([^"]+)"', page).group(1).decode()
    req = urllib.request.Request(base + "/login", method="POST",
                                 data=json.dumps({"email": user, "password": pw, "_csrf": token}).encode(),
                                 headers={"Content-Type": "application/json", "Accept": "application/json",
                                          "X-Csrf-Token": token})
    try:
        with op.open(req, timeout=60) as r:
            return r.status == 200 and b"redir" in r.read(), r.status
    except urllib.error.HTTPError as e:
        return False, e.code


# LDAP: an allowed user logs in with their username; one who is in the directory but not on the
# allowlist, and a wrong password, are refused
if len(sys.argv) >= 6:
    ldap_user, ldap_pw = sys.argv[4], sys.argv[5]
    ok, code = fresh_login(ldap_user, ldap_pw)
    step(f"LDAP login as {ldap_user}", ok, f"HTTP {code}")
    code, data = get_as(someone_else, pdf_url)
    step("the PDF is refused to someone outside the project", code == 403 and b"%PDF" not in data, f"HTTP {code}")
    # nginx makes a server error of any refusal but 401 and 403
    code, data = get_as(someone_else, pdf_url.replace(project, "0" * 24, 1))
    step("the PDF of a deleted project is refused, not a server error", code == 403, f"HTTP {code}")
    ok, code = fresh_login(ldap_user, ldap_pw + "x")
    step("LDAP login with a wrong password is refused", not ok, f"HTTP {code}")
    if len(sys.argv) >= 8:
        ok, code = fresh_login(sys.argv[6], sys.argv[7])
        step(f"LDAP login as {sys.argv[6]}, who is not on the allowlist, is refused", not ok, f"HTTP {code}")
print("all good")
