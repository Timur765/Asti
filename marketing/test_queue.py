import unittest, tempfile, time
from unittest.mock import patch
import server as s

class Queue(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for key,value in dict(DB=tmp.name+'/q',ACCOUNT='example',ACTIVE=True).items():
            p=patch.object(s,key,value)
            p.start()
            self.addCleanup(p.stop)
        s.init()
        s.change(dict(action='add',video='https://example.org/a.mp4',caption='Пример',due=int(time.time())+600))
        self.item=dict(action='queue',account='example',id=self.row()['id'])
    def row(self):
        with s.db() as c: return c.execute('SELECT * FROM reels').fetchone()
    def test_disabled(self):
        with patch.object(s,'ACTIVE',False), self.assertRaises(ValueError): s.change(self.item)
    def test_cancel(self):
        s.change(self.item)
        s.change(dict(self.item,action='cancel'))
        self.assertEqual(self.row()['state'],'draft')
    def send(self,result,state):
        s.change(self.item)
        with s.db() as c: c.execute('UPDATE reels SET due=?',(int(time.time()),))
        with patch.object(s.time,'sleep'), patch.object(s,'graph',side_effect=[dict(username='example',user_id='1'),dict(id='2'),dict(status_code='FINISHED'),result]) as g:
            s.tick()
            s.tick()
            self.assertEqual(g.call_count,4)
            self.assertEqual(self.row()['state'],state)
    def test_timeout(self): self.send(TimeoutError(),'check')
    def test_publish(self): self.send(dict(id='3'),'published')
