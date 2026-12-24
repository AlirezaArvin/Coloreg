"""python3 server/test_server.py : runs a real server on a free port with temporary folders."""
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
PASSWORD = 'correct horse battery'
CASE = {'id': 'c1', 'name': 'بیمار', 'date': '2026-12-30', 'phone': '0912'}
PDF = b'%PDF-1.4\n' + os.urandom(300_000)


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        root = Path(self.folder.name)
        self.data, self.backups = root / 'data', root / 'backups'
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            self.port = s.getsockname()[1]
        self.env = {**os.environ, 'COLOREG_DATA': str(self.data), 'COLOREG_BACKUPS': str(self.backups),
                    'COLOREG_PORT': str(self.port), 'COLOREG_KEEP_BACKUPS': '2', 'COLOREG_MAX_FILE_MB': '1',
                    'PYTHONDONTWRITEBYTECODE': '1'}
        self.count = 0
        self.cookie = ''
        self.assertEqual(self.users('add', 'Dr.A').returncode, 0)
        self.start()
        self.cookie = self.login()[1]

    def tearDown(self):
        self.stop()
        self.folder.cleanup()

    def start(self):
        self.server = subprocess.Popen([sys.executable, HERE / 'app.py'], env=self.env,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                if self.call('GET', 'api/health')[0] == 200 and any(p.name[-1] == 'Z' for p in self.backups.iterdir()):  # the first automatic backup is done
                    return
            except OSError:
                pass
            time.sleep(0.05)
        self.fail('server did not start')

    def stop(self):
        self.server.kill()
        self.server.wait()

    def call(self, method, path, body=None, headers=None, raw=False):
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
        headers = {'X-Coloreg': '1'} if headers is None else headers
        headers = {'Cookie': self.cookie, **headers}
        request = urllib.request.Request(f'http://127.0.0.1:{self.port}/{path}', body, headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=10) as r:
                data = r.read()
                return r.status, data if raw else json.loads(data)
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.read()

    def users(self, *args, password=PASSWORD):
        return subprocess.run([sys.executable, HERE / 'users.py', *args], env=self.env, input=password + '\n', capture_output=True, text=True)

    def login(self, name='dr.a', password=PASSWORD, **headers):
        request = urllib.request.Request(f'http://127.0.0.1:{self.port}/api/login', json.dumps({'name': name, 'password': password}).encode(),
                                         {'X-Coloreg': '1', **{k.replace('_', '-'): v for k, v in headers.items()}}, method='POST')
        try:
            with urllib.request.urlopen(request, timeout=10) as r:
                self.set_cookie = r.headers['Set-Cookie']
                return r.status, self.set_cookie.split(';')[0]
        except urllib.error.HTTPError as e:
            with e:
                return e.code, None

    def op(self, kind, case_id='c1', op_id=None, **more):
        self.count += 1
        return self.call('POST', 'api/ops', {'id': op_id or f'o{self.count}', 'kind': kind, 'caseId': case_id, **more})

    def set(self, *path, value):
        return self.op('update', changes=[{'path': list(path), 'value': value}])

    def cases(self):
        return self.call('GET', 'api/state')[1]['cases']

    def upload(self, file_id='f1', body=PDF, case_id='c1', pages=2):
        info = {'caseId': case_id, 'name': 'سی‌تی.pdf', 'pdf': True, 'pages': [
            {'id': f'{file_id}p{i}', 'number': i + 1, 'section': 'ct', 'rotation': 0, 'order': i} for i in range(pages)]}
        return self.call('PUT', f'api/files/{file_id}', json.dumps(info).encode() + b'\n' + body)

    def backup(self, *args):
        return subprocess.run([sys.executable, HERE / 'backup.py', *args], env=self.env, capture_output=True, text=True)

    def test_cases(self):
        self.assertEqual(self.op('create', data=CASE)[0], 200)
        self.op('create', data={**CASE, 'name': 'other'})  # never overwrites
        self.set('report', 'values', 'a', value=1)
        self.set('report', 'values', 'b', value=2)
        self.set('followup', 'visits', {'id': 'v1'}, value={'id': 'v1', 'values': {}})
        self.set('followup', 'visits', {'id': 'v1'}, 'values', 'x', value='Yes')
        self.set('followup', 'visits', {'id': 'gone'}, 'values', 'x', value='Yes')
        self.assertEqual(self.cases(), [{**CASE, 'report': {'values': {'a': 1, 'b': 2}},
                                         'followup': {'visits': [{'id': 'v1', 'values': {'x': 'Yes'}}]}}])
        first = self.call('GET', 'api/state')[1]
        self.assertEqual(self.op('delete')[0], 200)
        after = self.call('GET', f"api/state?since={first['rev']}&epoch={first['epoch']}")[1]
        self.assertEqual((after['deleted'], after['full']), (['c1'], False))
        self.assertEqual(self.set('name', value='x')[0], 410)

    def test_everything_needs_login(self):
        self.op('create', data=CASE)
        self.upload()
        good = self.cookie
        for cookie in ('', 'coloreg_session=', 'coloreg_session=wrong', 'coloreg_session="'):
            self.cookie = cookie
            for method, path, body in [('GET', 'api/state', None), ('GET', 'api/files/f1', None), ('GET', 'api/cases/c1/pages', None),
                                       ('POST', 'api/ops', {}), ('PUT', 'api/files/f9', b'x'), ('PATCH', 'api/pages/f1p0', {}),
                                       ('DELETE', 'api/pages/f1p0', None), ('POST', 'api/logout', {}), ('GET', 'api/other', None)]:
                self.assertEqual(self.call(method, path, body)[0], 401, (cookie, method, path))
        self.cookie = good
        self.assertEqual(len(self.call('GET', 'api/cases/c1/pages')[1]), 2)
        self.assertEqual(self.call('POST', 'api/logout', {})[0], 200)
        self.assertEqual(self.call('GET', 'api/state')[0], 401)  # the old cookie is dead, not just forgotten

    def test_login_switch(self):
        self.op('create', data=CASE)
        self.cookie = ''
        self.stop()
        self.env['COLOREG_OPEN'] = '1'
        self.start()
        self.assertEqual(self.cases(), [CASE])
        self.assertEqual(self.set('phone', value='1')[0], 200)
        self.assertEqual(self.call('POST', 'api/ops', {}, headers={'Origin': 'http://evil.example'})[0], 403)
        self.stop()
        self.env['COLOREG_OPEN'] = '0'
        self.start()
        self.assertEqual(self.call('GET', 'api/state')[0], 401)

    def test_accounts(self):
        self.assertEqual(self.login(password='wrong password')[0], 401)
        self.assertEqual(self.login(name='nobody')[0], 401)
        self.login(X_Forwarded_Proto='https')
        for part in ('HttpOnly', 'Secure', 'SameSite=Strict'):
            self.assertIn(part, self.set_cookie)
        self.assertNotEqual(self.users('add', 'short', password='123').returncode, 0)
        self.assertNotEqual(self.users('add', 'dr.a').returncode, 0)
        self.users('password', 'dr.a', password='another password')
        self.assertEqual(self.call('GET', 'api/state')[0], 401)
        self.assertEqual(self.login()[0], 401)
        self.cookie = self.login(password='another password')[1]
        self.assertEqual(self.call('GET', 'api/state')[1]['user'], 'dr.a')
        self.users('remove', 'dr.a')
        self.assertEqual(self.call('GET', 'api/state')[0], 401)

    def test_sessions_expire(self):
        db = sqlite3.connect(self.data / 'coloreg.sqlite3')
        for column, age in (('seen_at', 13 * 3600), ('created_at', 8 * 86400)):
            self.cookie = self.login()[1]
            self.assertEqual(self.call('GET', 'api/state')[0], 200)
            db.execute(f'UPDATE sessions SET {column} = ?', (time.time() - age,))
            db.commit()
            self.assertEqual(self.call('GET', 'api/state')[0], 401)
        db.close()

    def test_guessing_is_limited(self):
        with ThreadPoolExecutor(12) as pool:
            codes = list(pool.map(lambda _: self.login(password='wrong password', X_Real_IP='1.1.1.1')[0], range(12)))
        self.assertEqual((codes.count(401), codes.count(429)), (8, 4))
        self.assertEqual(self.login(X_Real_IP='1.1.1.1')[0], 429)
        self.assertEqual(self.login(X_Real_IP='2.2.2.2')[0], 200)  # others are not locked out

    def test_repeated_op_and_survives_kill(self):
        self.op('create', data=CASE)
        self.op('update', op_id='same', changes=[{'path': ['phone'], 'value': '1'}])
        self.set('phone', value='2')
        self.op('update', op_id='same', changes=[{'path': ['phone'], 'value': '1'}])
        self.stop()  # kill -9
        self.start()
        self.assertEqual(self.cases()[0]['phone'], '2')

    def test_parallel_edits(self):
        self.op('create', data=CASE)
        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(lambda i: self.call('POST', 'api/ops', {
                'id': f'par{i}', 'kind': 'update', 'caseId': 'c1', 'changes': [{'path': ['notes', f'k{i}'], 'value': i}]}), range(40)))
        self.assertEqual({r[0] for r in results}, {200})
        self.assertEqual(len(self.cases()[0]['notes']), 40)

    def test_bad_input(self):
        self.assertEqual(self.op('create', data={'id': 'c1'})[0], 400)
        self.assertEqual(self.op('create', case_id='../x', data=CASE)[0], 400)
        self.assertEqual(self.call('POST', 'api/ops', b'nonsense')[0], 400)
        self.op('create', data=CASE)
        self.assertEqual(self.set('date', value='tomorrow')[0], 400)
        self.assertEqual(self.cases(), [CASE])

    def test_closed_to_other_sites_and_paths(self):
        self.assertEqual(self.call('POST', 'api/ops', {}, headers={'Origin': 'http://evil.example'})[0], 403)
        self.assertEqual(self.call('GET', 'api/state', headers={'Host': 'evil.example'})[0], 403)
        for path in ('.git/config', 'server/app.py', 'js/../server/app.py', 'js/%2e%2e/server/app.py', 'js/..%2f..%2f..%2f..%2fetc/passwd'):
            self.assertEqual(self.call('GET', path)[0], 404, path)
        self.assertEqual(self.call('GET', 'js/app.js', raw=True)[0], 200)

    def test_files(self):
        self.assertEqual(self.upload()[0], 410)  # no such patient
        self.op('create', data=CASE)
        self.assertEqual(self.upload()[0], 200)
        self.assertEqual(self.upload()[0], 200)  # a repeated upload changes nothing
        self.assertEqual(self.upload(body=b'different')[0], 409)
        self.assertEqual(self.upload('f2', body=b'x' * 1024 * 1024 + b'x')[0], 413)
        self.assertEqual(self.call('GET', 'api/files/f1', raw=True), (200, PDF))
        self.assertEqual(self.call('PATCH', 'api/pages/f1p0', {'rotation': 90})[0], 200)
        pages = self.call('GET', 'api/cases/c1/pages')[1]
        self.assertEqual([(p['id'], p['rotation'], p['name']) for p in pages], [('f1p0', 90, 'سی‌تی.pdf'), ('f1p1', 0, 'سی‌تی.pdf')])
        self.call('DELETE', 'api/pages/f1p0')
        self.assertEqual(self.call('GET', 'api/files/f1', raw=True)[0], 200)
        self.call('DELETE', 'api/pages/f1p1')
        self.assertEqual(self.call('GET', 'api/files/f1')[0], 404)
        self.assertEqual(self.backup('run').returncode, 0)
        self.assertEqual(list((self.data / 'files').iterdir()), [])

    def test_backup_and_restore(self):
        self.op('create', data=CASE)
        self.upload()
        before = self.call('GET', 'api/state')[1]
        self.assertEqual(self.backup('run').returncode, 0)
        good = sorted(p.name for p in self.backups.iterdir() if p.is_dir())[-1]
        self.users('add', 'later')
        self.users('remove', 'dr.a')
        self.assertIn('Stop the server', self.backup('restore', good).stderr)
        self.stop()
        done = self.backup('restore', good)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.start()
        self.assertEqual(self.call('GET', 'api/state')[0], 401)
        self.assertEqual(self.login()[0], 401)  # the removed account did not come back
        self.cookie = self.login('later')[1]
        self.assertEqual(self.cases(), [CASE])
        self.assertEqual(self.call('GET', 'api/files/f1', raw=True), (200, PDF))
        # an open browser is told to load everything again
        self.assertTrue(self.call('GET', f"api/state?since={before['rev']}&epoch={before['epoch']}")[1]['full'])

    def test_backups_detect_damage_and_expire(self):
        self.op('create', data=CASE)
        self.upload()
        for _ in range(3):
            self.assertEqual(self.backup('run').returncode, 0)
        kept = sorted(p for p in self.backups.iterdir() if p.is_dir())
        self.assertEqual(len(kept), 2)
        # live damage does not reach backups
        (self.data / 'files' / 'f1').write_bytes(b'damaged')
        self.assertEqual(self.backup('verify').returncode, 0)
        (kept[-1] / 'files' / 'f1').write_bytes(b'damaged')
        self.assertIn('damaged', self.backup('verify').stdout)
        self.stop()
        self.assertNotEqual(self.backup('restore', kept[-1].name).returncode, 0)
        db = sqlite3.connect(self.data / 'coloreg.sqlite3')
        self.assertEqual(db.execute('SELECT count(*) FROM cases').fetchone()[0], 1)
        db.close()


if __name__ == '__main__':
    unittest.main(verbosity=2)
