# Load test (#22)

The report for the Institute server runs is in
[docs/load-test.md](../../docs/load-test.md).

`load-test.mjs` simulates people writing in the editor at the same time, to
measure how many people the server can take at once. Each
simulated person does what a browser does:

1. logs in through the login form (`/login`);
2. opens their own project, "Load test", which it makes the first time;
3. opens the editor page. If every editor place is taken, the page is the
   waiting room: it asks for a place every 10 seconds, as the waiting room
   does, and records how long it waited and its place in the queue
   (`EDITOR_SESSION_LIMIT`, `EDITOR_SESSION_MAX`);
4. opens the real-time connection (socket.io over a WebSocket, as the editor
   does) and opens `main.tex`;
5. types a few characters every couple of seconds just before
   `\end{document}`, one edit at a time, waiting for the server to apply each.
   After 400 characters it deletes them again, so the file stays small;
6. compiles about once a minute (the first at a random time in the first
   minute), polls the compile queue as the editor does while it waits, and
   downloads the PDF;
7. renews its editor place every minute, as the editor does while someone is
   active;
8. if the connection drops or a step fails, comes back as the editor does:
   after about 5 seconds, then 10, 20, 40, and at most a minute apart, through
   the editor page (and the waiting room) again.

It needs Node.js 22 or later and no packages. It does not load the editor's
JavaScript, CSS or fonts (browsers cache those), and it does not put two people
in the same file (collaboration on one file is checked by hand, #16).

## Test accounts

The accounts file has one account per line: the login, a space, the password.
Lines starting with `#` are skipped. Keep it out of git (`results/` and
`accounts*.txt` are ignored here).

Local accounts work next to LDAP: a login with an email address goes to a
local account. `create-accounts.mjs` makes them as a site admin would from
`/admin/register`, with random passwords, and writes the file (readable only by
you):

```
LOAD_TEST_ADMIN_PASSWORD='...' node create-accounts.mjs \
  --url http://SERVER:8080 --admin ADMIN_EMAIL --count 15 --out accounts.txt
```

That makes `loadtest01@loadtest.invalid` to `loadtest15@loadtest.invalid`.
`.invalid` addresses can never receive mail, so the activation emails go
nowhere. The app lets one address set 6 passwords a minute, so the script sets
5 a minute: 15 accounts take about three minutes, 50 about ten. Running it
again gives the same accounts new passwords. Afterwards, delete the accounts
from the admin pages; that deletes their projects too.

## Running it

Announce it in the group first: test users take editor places and compile
slots that real people would get. Run it from a machine that reaches the app
directly on port 8080, so that the Institute proxy is not part of what is
measured.

```
node load-test.mjs --url http://SERVER:8080 --accounts accounts.txt \
  --users 10 --ramp 120 --duration 300
```

| Option | Default | |
| --- | --- | --- |
| `--users N` | every account | how many people |
| `--ramp SECONDS` | 60 | start them evenly over this long |
| `--duration SECONDS` | 300 | then keep everyone working this long |
| `--edit-every MS` | 2000 | type this often (give or take 20%) |
| `--chars N` | 6 | characters per edit |
| `--compile-every SECONDS` | 60 | compile about this often (give or take 20%) |
| `--no-pdf` | | do not download the PDF |
| `--logins-per-minute N` | 15 | the app allows 20 logins a minute from one address |
| `--wait-timeout SECONDS` | 600 | give up on the waiting room after this long |
| `--project NAME` | `Load test` | the project each account uses |
| `--out DIR` | `results/<time>` | where the report goes |

Every 10 seconds it prints how many are editing, waiting and compiling, with
running totals. Ctrl+C stops it early: it finishes what is in flight and still
writes the report. Test users give their editor places back within two and a
half minutes of stopping.

Logins are paced (15 a minute by default), so with 50 users use a ramp of at
least 200 seconds, or the later ones log in after the ramp.

Start small: 10 to 15 users on the Institute server, then 50 on a server of
the size we launch on.

## The report

`results/<time>/` holds:

- `summary.md`: the table below, peaks, counts and errors;
- `timeline.csv`: every 10 seconds, how many were editing, waiting and
  compiling, edits applied, the slowest edit, compiles and failures, errors.
  Graph it next to the server's CPU;
- `results.json`: all of it, with the settings used.

| Step | What it measures |
| --- | --- |
| login | the login form, including waiting for the login pace |
| editor page | loading the editor page once admitted |
| waiting room | from being sent to the waiting room to getting a place |
| connect and join project | socket handshake until the project is joined |
| open file | joining `main.tex` |
| edit accepted | an edit until the real-time service took it |
| edit applied | an edit until the document updater applied it and told the editor. Slow here means typing feels laggy |
| compile | pressing Recompile until the answer, including the queue |
| compile queue wait | how long a compile waited for a slot (only compiles that queued) |
| compile, server side | the compile itself, as the server timed it |
| PDF download | fetching the PDF |
| back to editing after a lost connection | from losing the connection (or a failed step) to typing again |

`reconnect attempts` counts the tries after a drop. Compile counts are by the
status the server answered: `success`, `failure`
(LaTeX errors, not expected here), `timedout`, `unavailable` (the compile
queue turned it away: full, or waited too long), `too-recently-compiled`, and
so on.

## The server side

The tool sees only what a browser sees. At the same time, on the server:

```
sh sample-host.sh > host-$(date -u +%Y%m%dT%H%M%SZ).csv
```

records each container's CPU and memory and the load average every 5 seconds.
`/admin/capacity` shows the editor places and the compile queue as the admin
sees them.

## Tests

`npm test` (or `node --test test/*.test.mjs`) checks the socket.io packets,
the cookie and CSRF handling, the accounts file, the login pace and the report.
