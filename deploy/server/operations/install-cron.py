#!/usr/bin/env python3
"""Install just this app's user crontab block; host timezone must be UTC."""
import subprocess as sp
start='# BEGIN IITMANDI LATEX OPERATIONS'
end='# END IITMANDI LATEX OPERATIONS'
zone=sp.check_output(['timedatectl','show','-p','Timezone','--value'],text=True).strip()
if zone not in ('UTC','Etc/UTC'):
    raise SystemExit('Review cron schedules for non-UTC server timezone: '+zone)
r=sp.run(['crontab','-l'],capture_output=True,text=True)
if r.returncode==1 and 'no crontab for' in r.stderr.lower():
    old=''
elif r.returncode!=0:
    raise RuntimeError(r.stderr.strip() or f'crontab -l exit status {r.returncode}')
else:
    old=r.stdout
kept=[]
inside=False
for line in old.splitlines(keepends=True):
    stripped=line.strip()
    if stripped==start:
        if inside:
            raise SystemExit(f'Refusing to edit crontab: nested {start} without {end}')
        inside=True
        continue
    if stripped==end and inside:
        inside=False
        continue
    if not inside:
        kept.append(line)
if inside:
    raise SystemExit(f'Refusing to edit crontab: {start} is missing matching {end}')
old=''.join(kept)
block='''# BEGIN IITMANDI LATEX OPERATIONS
# Host UTC: daily 03:15 IST, Sunday restore check 03:45 IST.
45 21 * * * /usr/bin/python3 /srv/iitmandi-latex/operations/job.py backup 2>&1 | /usr/bin/logger -t iitmandi-latex-backup
15 22 * * 6 /usr/bin/python3 /srv/iitmandi-latex/operations/job.py restore 2>&1 | /usr/bin/logger -t iitmandi-latex-restore
*/5 * * * * /usr/bin/python3 /srv/iitmandi-latex/operations/monitor.py 2>&1 | /usr/bin/logger -t iitmandi-latex-monitor
# END IITMANDI LATEX OPERATIONS
'''
sp.run(['crontab','-'],input=old.rstrip()+'\n'+block,check=True,text=True)
print('Installed daily backup, weekly restore verification, five-minute local health monitoring')
