# Load tests (#22)

## 600 people within five minutes, 1 January 2027

A morning on which everybody comes at once. On a throwaway copy of the live
build with 8 processors and 8 GB for the app. 24 groups of 25 people, each group
from its own address, came within the time given; each person made a new
project, typed 6 characters every 2 seconds and compiled about once a minute.

| | 600 in 10 minutes | 600 in 5 minutes | 600 in 5 minutes |
| --- | --- | --- | --- |
| containers made in advance | none | 300 | 600 |
| compile slots | 16 | 16 | 32 |
| compile time with the wait, median | 94 s | 67 s | 3.1 s |
| the slowest one in twenty of the slowest group | 192 s | 196 s | 5.9 s |
| compiles without an answer when the test ended | 214 of 1,786 | 239 of 1,257 | 0 of 2,046 |
| edit applied, median | 4 ms | 4 ms | 4 ms |

The server can make about 0.7 containers a second while people compile, and 1.5
when it is quiet. When more new people come than that, all slots are taken by
compiles that wait for Docker, and those whose container is up wait behind them.
With `COMPILE_READY_CONTAINERS` the containers are there before the people:
600 take seven minutes to make. The load of the server (48 processors) was 24 at
most, and 18 GB of memory stayed available.


## 300 people, 30 December 2026

On a throwaway copy of the live build `1fa526dfbd` with 8 processors and 8 GB
for the app, 16 compile slots and room for 400 editors. Twelve groups of 25
people, each group from its own address, came within 80 seconds; each person
typed 6 characters every 2 seconds and compiled about once a minute.

| | a container for each compile | containers that stay up |
| --- | --- | --- |
| compile time with the wait, median / p95 | 131 / 176 s | 1.4 / 2.9 s |
| of that, waiting for a slot | 137 s, nearly all compiles | nobody waited |
| compile itself, median / p95 | 12.8 / 20 s | 1.2 / 2.7 s |
| edit applied, median / p95 | 5 / 8 ms | 4 / 8 ms |
| errors | compiles that took more than 3 minutes | 0 |

**Why it was slow:** not the processors (the app used 1.3 of 8), but the disk.
It confirms a write in 8.4 ms, and Docker waits for dozens of such writes, one
after the other, each time it creates or starts a container. An empty container
took 0.5 s to start on the quiet server and up to 9 s with sixteen at once. A
command in a container that is up needs no such writes: twelve small compiles
at once took 0.3 s instead of 3.0 s. So compile containers now stay up between
compiles (`COMPILE_WARM_CONTAINERS`,
[deploy/iitmandi/README.md](../deploy/iitmandi/README.md)).

**What is left:** the first compile of a project still creates its container.
When 300 people compile for the first time within two minutes, half of them
wait 50 seconds or more; the server creates about 1.4 containers a second. A
class that starts together is better off opening its projects a few minutes
before.

## 50 and 100 people, 25 December 2026

Measured on 25 December 2026 on the Institute server. The test ran on a
throwaway copy of the live build `56823a6420`, with the live limits of that day: 8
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
Nobody was sent to the waiting room; its limit was 100 at once.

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
