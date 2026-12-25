# Load test with 50 and 100 people (#22)

Measured on 25 December 2026 on the Institute server. The test ran on a
throwaway copy of the live build `56823a6420`, with the live limits: 8
processors and 8 GB for the app, 8 compile slots, 100 editor places at once
and 200 at most, and each compile in its own container. The load came from the
server itself with `tools/load-test`. Each person typed 6 characters every 2
seconds and compiled about once a minute.

| | 50 people, 200 s at full load | 100 people, 150 s at full load |
| --- | --- | --- |
| edits applied | 4,438 | 9,438 |
| edit applied, median / p95 / max | 4 / 6 / 81 ms | 4 / 5 to 6 / 34 ms |
| compiles, all successful | 145 | 299 |
| compile time, median / p95 / max | 2.7 / 8.0 / 10.5 s | 3.1 to 3.9 / 8.2 to 11.7 / 13.9 s |
| compiles that waited in the queue | 4, for 2.5 s | 80, at most 6.6 s |
| errors | 0 | 0 |
| app: highest CPU, highest memory | 127% of 800%, 19% of 8 GB | 243% of 800%, 23% of 8 GB |
| database: highest CPU | 90% of 400% | 99% of 400% |
| load of the server (48 processors), highest | 9.4 | 6.6 |

The 100 people came from four addresses, because the app allows 20 logins a
minute from one address. The ranges above are over these four groups of 25.
Nobody was sent to the waiting room; its limit is 100 at once.

Earlier, on 23 December 2026, build `e65a0be839`, 50 people for 5 minutes:
307 compiles, 0 errors, and 3 compiles waited 2.5 s.

Not covered: the Institute's proxy and campus network, sign-in with Google,
two people in one file ([collaboration-16.md](../doc/testing/collaboration-16.md)),
long theses at the same time, and a real browser's work.

What it means: 100 people writing and compiling at once is fine. The compile
slots are the first thing that gets short, and then people wait some seconds.

Proposal for the first group (#117): up to 100 people with the editor open at
once. Look at the compile queue wait alert
([deploy/server/operations/README.md](../deploy/server/operations/README.md))
before adding more.
