import copy,json,unittest
from pathlib import Path
from verify_messages import verify
class VerifierTests(unittest.TestCase):
 def setUp(self):
  self.m={'ID':'synthetic-fixture','Subject':'A Test Email from IIT Mandi LaTeX','From':{'Name':'IIT Mandi LaTeX','Address':'noreply@iitmandi-latex.test'},'To':[{'Name':'','Address':'capture@iitmandi-latex.test'}],'ReplyTo':[{'Name':'','Address':'support@iitmandi-latex.test'}],'HTML':'<p>IIT Mandi LaTeX</p><a href="http://localhost:18080">Open</a>','Text':'IIT Mandi LaTeX http://localhost:18080'}
  self.e={'scenario':'testEmail','messageId':'synthetic-fixture','from':self.m['From'].copy(),'to':copy.deepcopy(self.m['To']),'replyTo':copy.deepcopy(self.m['ReplyTo']),'origin':'http://localhost:18080','action':{'pathPattern':'/?','query':{}}}
 def rejected(self):self.assertFalse(verify(self.m,self.e)['passed'])
 def test_valid(self):self.assertTrue(verify(self.m,self.e)['passed'])
 def test_wrong_scheme(self):self.m['HTML']=self.m['HTML'].replace('http:','https:');self.rejected()
 def test_wrong_host(self):self.m['HTML']=self.m['HTML'].replace('localhost','elsewhere.test');self.rejected()
 def test_wrong_port(self):self.m['HTML']=self.m['HTML'].replace('18080','18081');self.rejected()
 def test_wrong_route(self):self.m['HTML']=self.m['HTML'].replace('18080','18080/wrong');self.rejected()
 def test_empty_links(self):self.m['HTML']='<p>IIT Mandi LaTeX</p>';self.m['Text']='IIT Mandi LaTeX';self.rejected()
 def test_recipient(self):self.m['To'][0]['Address']='wrong@iitmandi-latex.test';self.rejected()
 def test_sender(self):self.m['From']['Name']='Wrong';self.rejected()
 def test_replyto(self):self.m['ReplyTo']=[];self.rejected()
 def test_plain_text_mismatch(self):self.m['Text']='No corresponding URL';self.rejected()
 def test_placeholder(self):self.m['Text']+=' __appName__';self.rejected()
 def test_upstream_brand(self):self.m['Text']+=' ShareLaTeX';self.rejected()
 def test_image_alt_brand(self):self.m['HTML']+='<img alt="Overleaf">';self.rejected()
 def test_scenario(self):self.e['scenario']='passwordChanged';self.rejected()
 def test_message_id(self):self.e['messageId']='wrong';self.rejected()
 def test_query_parameters(self):
  self.e['scenario']='passwordResetRequested';self.m['Subject']='Password Reset - IIT Mandi LaTeX'
  self.e['action']={'pathPattern':'/user/password/set','query':{'passwordResetToken':'REDACTED','email':'capture@iitmandi-latex\\.test'}}
  u='http://localhost:18080/user/password/set?passwordResetToken=REDACTED&email=capture%40iitmandi-latex.test'
  self.m['HTML']=f'<a href="{u}">Reset</a>';self.m['Text']=u
  self.assertTrue(verify(self.m,self.e)['passed'])
  self.m['HTML']=self.m['HTML'].replace('&email=capture%40iitmandi-latex.test','');self.rejected()
 def test_extra_text_query(self):self.m['Text']+=' http://localhost:18080?unexpected=1';self.rejected()
 def test_query_present_only_in_text(self):self.m['Text']='http://localhost:18080?unexpected=1';self.rejected()
 def test_baseline_known_replyto_defect(self):
  root=Path(__file__).parents[1];manifest=json.loads((root/'configuration/baseline-audit-manifest.json').read_text())
  for row in manifest['messages']:
   m=json.loads((root/'configuration'/row['file']).read_text());r=verify(m,row)
   self.assertEqual(r['errors'],[] if row['scenario']=='projectInvite' else ['Reply-To mismatch'])
if __name__=='__main__':unittest.main(verbosity=2)
