# Eight compiles at the same moment: waiting time and disk growth (#163)

On 25 December 2026, 02:46 to 02:50 IST, eight small projects were compiled at the same moment on a throwaway copy of the live build `da59481a0e`. This was done twice: once with all eight projects in one account, and once with the eight projects spread over three accounts.

**In short**
- **One person gets one compile at a time.** Eight projects of one person run one after the other, even when compile slots are free. The last answer came after 36.1 s, and 78% of the total time was waiting.
- **Different people are served side by side.** With three accounts, three compiles ran together. A fourth slot stayed empty while five compiles waited, because each of them belonged to one of the same three people.
- **One small project needs about 1 MiB** of temporary disk after two compiles. Deleting the output removes the compile folder at once. The finished builds stay until the timed cleanup.
- **The disk reserve does not need to change** because of compiles.

## How it was measured

- **Copy:** the same image as the live site, on the same server, with its own database and its own data. It was not the live site, and no live project was used.
- **Project:** the example project that a new user gets. It uses pdfLaTeX with a small bibliography and gives a PDF of 222 KB.
- **Compile limits:** one CPU and 1.5 GiB of memory for each compile, as on the live site.
- **Queue:** 4 compile slots, turns of 60 s, at most 2 paused compiles, at most 300 s of waiting.
- **Run A:** one account, eight new projects, all compiled at once. When all were finished, all eight were compiled again. Then their output was deleted.
- **Run B:** three accounts with 3, 3 and 2 new projects, all compiled at once, one round only. Then their output was deleted.
- **Disk:** the size of the compile folders and of the finished builds was read about every 0.3 s.

The copy differs from the live site in two ways. The live site has **8** compile slots, not 4. Its app may use 8 CPUs, and the app of the copy 2. The second difference hardly mattered: in run B the app was held back by its CPU limit for only 0.7 s in all.

## Waiting time

Every compile succeeded. The times are seconds from the moment when all eight were sent.

| Run | Answers came after | One compile takes | Share of waiting |
| --- | --- | --- | --- |
| A, first round (new projects) | 4.5, 9.0, 13.4, 17.7, 22.1, 26.5, 31.4, 36.1 | 4.3 to 4.9 | 78% |
| A, second round (compiled before) | 1.7, 3.5, 5.2, 6.9, 9.0, 10.7, 12.3, 14.0 | 1.6 to 2.1 | 78% |
| B, three accounts (new projects) | 5.5, 7.8, 7.8, 12.1, 13.0, 13.9, 19.1, 19.3 | 5.2 to 7.6 | 49% |

The share of waiting is the waiting time of all eight compiles divided by their total time.

**Why run A is slow.** The queue starts a compile only if the same person has no other compile that is running or paused (`canStart` in `services/web/app/src/Features/Compile/CompileQueue.mjs`). So the first number is about **one person with eight projects, not about eight people**. In run B the queue itself reported 3 running and 5 waiting, with 4 slots.

An earlier try with eight projects in one account gave up after 30 s. The start times of its compiles show the same pattern, one about every 4.5 s. Six were finished, the seventh was cut off, and the eighth had not started.

**Why one compile takes 4.5 s.** A new project needs three runs of pdfLaTeX and two of BibTeX. That takes about 3.5 s. Starting the compile container takes about 0.3 s. The rest is copying files in and out. The second compile needs only one run of pdfLaTeX, which takes about 1.25 s. No font cache was built, because pdfLaTeX does not need one.

**Why one compile takes longer in run B.** LaTeX itself was not slower: 3.4 to 3.7 s. Starting several containers at the same moment took longer, 0.5 to 1.9 s each. Copying the files also took longer.

### What this means on the live site

- **Eight different people:** all eight compiles should start at once, because there are 8 slots. Each person should wait for their own compile only, about 5 to 8 s for a small new project. This follows from the queue code and from run B. It was not measured with eight accounts.
- **A ninth person** waits until one of the eight is finished, or until a long compile has used its turn of 60 s.
- **One person with several projects:** the waiting of run A happens on the live site too. More slots do not change it. This is intended, so that one person cannot take all the slots.

## Disk

Sizes are KiB on disk, compile folders and finished builds together.

| Moment | Run A: 8 projects, 2 rounds | Run B: 8 projects, 1 round |
| --- | --- | --- |
| Before | 7,203 | 12,011 |
| Peak | 14,987 (sampled 14,690) | 17,443 (sampled 17,159) |
| Steady, after the last compile | 14,987 | 17,443 |
| After the output was deleted | 12,011 (sampled 11,719) | 14,435 (sampled 14,151) |
| Growth up to the peak | 7,784 | 5,432 |
| Left behind | 4,808 | 2,424 |
| Compile folders before, at the peak, after | 11, 19, 11 | 11, 19, 11 |

The file system reports new files a little late. The last build was therefore missing from the last samples. The table gives the settled size, and the sampled size in brackets. The settled size of the builds was read again after each run. The settled peak is the last sampled size of the compile folders plus that number.

- **The peak is the end of the run.** The size grew step by step with each finished compile. No higher point was seen in between.
- **One small project** holds about 376 KiB in its compile folder, 303 KiB for the first build and 298 KiB for the second. That is about 1 MiB.
- **A second compile** does not make the compile folder larger. It adds one more build.
- **Deleting the output** answered in about 0.1 s and removed all eight compile folders.
- **What is left behind:** the finished builds, 601 KiB for each project of run A and 303 KiB for each project of run B. The 11 folders that remain are from earlier checks on the copy, not from these runs.
- **Stopped compile containers** also stay for a while. They hold about 3 kB each here, so they do not matter for the disk.

The builds that are left go away by themselves about 90 minutes after they were made. Stopped containers go within about two hours. A compile folder that nobody deletes goes after 24 hours without a compile. These times were observed on 7 and 12 December, see [`disk-runway-118.md`](disk-runway-118.md). They were not observed again here.

## What this means for the disk reserve

- **The number of slots does not decide the disk use.** The queue limits how many compiles run at once. Every project that was compiled in the last hours keeps its files. So the number of active projects counts.
- **Small projects:** 200 people with two projects each would hold about 400 MiB.
- **Large projects:** the estimate in `disk-runway-118.md` stays the one to plan with. It gives about 23 GB for 400 projects of the size of a thesis.
- **Compared with the reserve:** the disk has 3.4 TiB, 6% in use. The reserve of 15% is about 525 GiB. Even the large estimate is about 4% of that.
- **What the reserve does:** it decides when people may no longer go over their storage quota. It does not stop compiles. When less than 10% of the disk is free, the compile service keeps compile folders for a shorter time.

No change of the reserve is needed because of compiles.

## Not measured

- **Eight different people at once.** The copy had three accounts.
- **Eight slots.** The copy had 4.
- **Cancelled compiles.** They were measured on 7 December: a stopped compile keeps its folder and a partial PDF (`disk-runway-118.md`).
- **The timed cleanup.** The copy was meant to exist for less than an hour, which is too short for it.
- **Large projects, LuaLaTeX and XeLaTeX.** They take longer and need more disk. The first LuaLaTeX or XeLaTeX compile also builds a font cache.
- **The live site itself.** Nothing was compiled there.
- **Short peaks inside one compile.** Files that existed for less than about 0.3 s, or that the file system had not reported yet, are not in the numbers.
