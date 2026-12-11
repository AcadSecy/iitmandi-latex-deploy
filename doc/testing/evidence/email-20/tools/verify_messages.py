"""Read-only verifier. Inputs are message JSON and a trusted per-action manifest.

Use raw messages in the private runtime directory before sanitizing. Checking a
sanitized message establishes structure only, not token validity or delivery.
"""
import argparse,json,re
from html.parser import HTMLParser
from urllib.parse import urlsplit,parse_qs
from pathlib import Path

class Body(HTMLParser):
 def __init__(self): super().__init__(convert_charrefs=True);self.links=[];self.visible=[];self.skip=0
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if tag in ('script','style'):self.skip+=1
  if tag=='a' and 'href' in a:self.links.append(a['href'])
  if tag=='img':self.visible.append(a.get('alt',''))
 def handle_endtag(self,tag):
  if tag in ('script','style'):self.skip=max(0,self.skip-1)
 def handle_data(self,data):
  if not self.skip:self.visible.append(data)

def verify(message,expected):
 errors=[]
 def check(ok,label):
  if not ok:errors.append(label)
 scenario=expected['scenario'];app=re.escape(expected.get('appName','IIT Mandi LaTeX'))
 subjects={
  'testEmail':rf'A Test Email from {app}',
  'passwordResetRequested':rf'Password Reset - {app}',
  'registered':rf'Activate your {app} Account',
  'projectInvite':expected.get('subjectPattern',r'(?!)'),
  'accessRequest':rf'.+ requested (editor|reviewer) access to .+ - {app}',
  'accessRequestGranted':rf'Your access request to .+ was granted - {app}',
  'accessRequestDeclined':rf'Your access request to .+ was declined - {app}',
  'ownershipNew':rf'Project ownership transfer - {app}',
  'ownershipPrevious':rf'Project ownership transfer - {app}',
  'sessionsCleared':rf'{app} security note: active sessions cleared',
  'passwordChanged':rf'{app} security note: password changed',
  'confirmCode':rf'Confirm your email address on {app} \((\d{{6}}|REDACTED-CODE)\)',
 }
 check(scenario in subjects,'unknown scenario')
 check(bool(re.fullmatch(subjects.get(scenario,r'(?!)'),message.get('Subject',''))),'subject/scenario mismatch')
 check(message.get('ID')==expected['messageId'],'message ID mismatch')
 check(message.get('From')==expected['from'],'From mismatch')
 check(message.get('To')==expected['to'],'recipient mismatch')
 check(message.get('ReplyTo',[])==expected['replyTo'],'Reply-To mismatch')
 check(not message.get('Cc') and not message.get('Bcc'),'unexpected extra recipient')
 html=message.get('HTML','');plain=message.get('Text','');check(bool(html and plain),'missing MIME alternative')
 body=Body();body.feed(html);visible=' '.join(body.visible)+' '+plain+' '+message.get('Subject','')
 check(not re.search(r'overleaf|sharelatex|share\s*latex|lee shalit',visible,re.I),'upstream visible branding')
 check(not re.search(r'\bundefined\b|__\w+__|\$\{[^}]+\}',visible),'unresolved placeholder')
 for text in expected.get('requiredText',[]):check(text in visible,'missing scenario text: '+text)
 plain_links=[u.rstrip(').,') for u in re.findall(r'https?://[^\s<>]+',plain)]
 origin=urlsplit(expected['origin']);wanted=(origin.scheme,origin.hostname,origin.port)
 for u in body.links+plain_links:
  v=urlsplit(u)
  try:port=v.port
  except ValueError:port=-1
  check((v.scheme,v.hostname,port)==wanted and not v.username and not v.password,'unexpected URL origin')
 check(set(body.links).issubset(set(plain_links)),'HTML/plain-text link mismatch')
 action=expected.get('action')
 for u in body.links+plain_links:
  v=urlsplit(u)
  allowed=bool(action and re.fullmatch(action['pathPattern'],v.path))
  check(allowed or (v.path in ('','/') and not v.query),'unexpected URL route')
 if action:
  actions=[u for u in body.links if re.fullmatch(action['pathPattern'],urlsplit(u).path)]
  check(bool(actions),'missing required HTML action link')
  check(any(re.fullmatch(action['pathPattern'],urlsplit(u).path) for u in plain_links),'missing required text action link')
  text_actions=[u for u in plain_links if re.fullmatch(action['pathPattern'],urlsplit(u).path)]
  check(set(actions)==set(text_actions),'action alternatives differ')
  for u in actions+text_actions:
   query=parse_qs(urlsplit(u).query,keep_blank_values=True)
   check(set(query)==set(action.get('query',{})),'unexpected/missing query parameters')
   for key,pattern in action.get('query',{}).items():
    check(len(query.get(key,[]))==1 and bool(re.fullmatch(pattern,query.get(key,[''])[0])),'invalid query parameter: '+key)
 else:
  check(not body.links,'unexpected action/body link')
 return {'scenario':scenario,'messageId':message.get('ID'),'passed':not errors,'errors':sorted(set(errors)),
         'scope':'sanitized structural audit' if expected.get('sanitized') else 'raw captured-message audit'}

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--manifest',required=True);args=p.parse_args()
 path=Path(args.manifest);manifest=json.loads(path.read_text());results=[]
 for e in manifest['messages']:
  m=json.loads((path.parent/e['file']).read_text());results.append(verify(m,e))
 print(json.dumps({'count':len(results),'passed':sum(x['passed'] for x in results),'results':results},indent=2))
 raise SystemExit(0 if results and all(x['passed'] for x in results) else 1)
