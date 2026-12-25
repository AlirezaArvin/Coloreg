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
        self.assertEqual(self.users('add', 'Dr.A', 'attending').returncode, 0)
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
                                       ('DELETE', 'api/pages/f1p0', None), ('POST', 'api/logout', {}), ('GET', 'api/admin/users', None), ('GET', 'api/other', None)]:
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
        self.assertEqual(self.call('GET', 'api/admin/users')[0], 401)  # managing accounts still needs an admin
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
        self.assertNotEqual(self.users('add', 'short', 'intern', password='123').returncode, 0)
        self.assertNotEqual(self.users('add', 'dr.a', 'intern').returncode, 0)
        self.users('password', 'dr.a', password='another password')
        self.assertEqual(self.call('GET', 'api/state')[0], 401)
        self.assertEqual(self.login()[0], 401)
        self.cookie = self.login(password='another password')[1]
        self.assertEqual(self.call('GET', 'api/state')[1]['user'], 'dr.a')
        self.users('remove', 'dr.a')
        self.assertEqual(self.call('GET', 'api/state')[0], 401)

    def sign_in(self, name, role):
        self.assertEqual(self.users('add', name, role).returncode, 0)
        self.cookie = self.login(name)[1]
        return self.cookie

    def test_groups(self):
        full = {**CASE, 'brief': {'alerts': 'penicillin', 'plan': 'x'}, 'notes': {'ct': 'n'}, 'report': {'values': {'a': 1}},
                'followup': {'discharge': {'d': 1}, 'visits': []}}
        self.op('create', data=full)
        self.upload()
        attending = self.cookie
        admin = self.sign_in('boss', 'admin')
        for name, role in (('res', 'resident'), ('int', 'intern')):
            self.sign_in(name, role)
            state = self.call('GET', 'api/state')[1]
            self.assertEqual((state['role'], set(state['cases'][0]), state['withFiles']), (role, set(full), ['c1']))
            self.assertNotIn('book', state['access'])
            self.assertIn('admit', state['access'])
            for path in ('report', 'followup', 'brief', 'notes'):
                self.assertEqual(self.set(path, 'values', 'z', value=name)[0], 200)
            for answer in (self.set('name', value='x'), self.set('admittedAt', value='x'), self.op('delete'),
                           self.op('create', case_id='c2', data={**CASE, 'id': 'c2'}),
                           # one refused change refuses the whole operation
                           self.op('update', changes=[{'path': ['report', 'values', 'q'], 'value': 1}, {'path': ['phone'], 'value': '1'}])):
                self.assertEqual(answer[0], 403)
            self.assertEqual(self.call('GET', 'api/admin/users')[0], 403)
            self.assertEqual(self.call('PUT', 'api/admin/groups/intern', {'permissions': ['book']})[0], 403)
        self.cookie = attending
        case = self.cases()[0]
        self.assertEqual((case['name'], 'q' in case['report']['values']), (CASE['name'], False))
        self.assertEqual(self.call('GET', 'api/admin/users')[0], 403)

        # an admin manages people and never sees patients
        self.cookie = admin
        state = self.call('GET', 'api/state')[1]
        self.assertEqual((state['cases'], state['withFiles'], state['access']), ([], [], []))
        for method, path, body in (('GET', 'api/files/f1', None), ('GET', 'api/cases/c1/pages', None), ('DELETE', 'api/pages/f1p0', None)):
            self.assertEqual(self.call(method, path, body)[0], 403)
        self.assertEqual(self.set('report', 'values', 'z', value=1)[0], 403)

    def test_access_of_each_page(self):
        self.op('create', data={**CASE, 'brief': {'alerts': 'latex', 'plan': 'x'}, 'notes': {'ct': 'n'}, 'report': {'values': {'a': 1}},
                                'followup': {'visits': []}})
        self.upload()
        admin = self.sign_in('boss', 'admin')
        person = self.sign_in('int', 'intern')

        def give(overrides):
            self.cookie = admin
            self.assertEqual(self.call('PATCH', 'api/admin/users/int', {'overrides': overrides})[0], 200)
            self.cookie = person  # still signed in; the new access counts at once

        give({'file': False, 'followup': False, 'report_edit': False})
        state = self.call('GET', 'api/state')[1]
        self.assertEqual(state['access'], ['report', 'admit'])
        self.assertEqual(state['cases'], [{**CASE, 'brief': {'alerts': 'latex'}, 'report': {'values': {'a': 1}}}])
        self.assertEqual(state['withFiles'], [])
        for method, path, body in (('GET', 'api/files/f1', None), ('GET', 'api/cases/c1/pages', None),
                                   ('PATCH', 'api/pages/f1p0', {'rotation': 90}), ('DELETE', 'api/pages/f1p0', None)):
            self.assertEqual(self.call(method, path, body)[0], 403, path)
        self.assertEqual(self.upload('f2')[0], 403)
        self.assertEqual(self.set('report', 'values', 'a', value=2)[0], 403)
        give({'file': False, 'register': True, 'report_edit': False})
        status, answer = self.set('phone', value='5')
        self.assertEqual((status, answer['case']['phone'], 'notes' in answer['case']), (200, '5', False))  # answers are filtered too
        self.assertEqual(self.op('create', case_id='c2', data={**CASE, 'id': 'c2', 'report': {'values': {'a': 1}}})[0], 403)
        self.assertEqual(self.op('create', case_id='c2', data={**CASE, 'id': 'c2'})[0], 200)
        self.assertEqual(self.op('delete')[0], 403)
        give({p: False for p in ('file', 'report', 'followup', 'admit')})
        self.assertEqual(self.cases(), [])

    def test_admin_panel(self):
        self.sign_in('boss', 'admin')
        new = {'name': 'Sara', 'role': 'resident', 'password': PASSWORD}
        self.assertEqual(self.call('POST', 'api/admin/users', new)[0], 200)
        self.assertEqual(self.call('POST', 'api/admin/users', new)[0], 409)
        for bad in ({'name': 'a b'}, {'name': None}, {'role': 'king'}, {'password': 'short'}, {'password': None}):
            self.assertEqual(self.call('POST', 'api/admin/users', {**new, 'name': 'other', **bad})[0], 400, bad)
        sara = self.login('sara')[1]
        for body, status in (({'overrides': {'fly': True}}, 400), ({'overrides': {'book': 'yes'}}, 400), ({'role': 'x'}, 400), ({'password': 'x'}, 400)):
            self.assertEqual(self.call('PATCH', 'api/admin/users/sara', body)[0], status)
        self.assertEqual(self.call('PATCH', 'api/admin/users/nobody', {'role': 'intern'})[0], 404)
        # the group's access, then an exception, then a new group which clears the exception
        listing = self.call('PUT', 'api/admin/groups/resident', {'permissions': ['book', 'delete']})[1]
        self.assertEqual(listing['groups']['resident'], ['book', 'delete'])
        self.assertEqual(self.call('PUT', 'api/admin/groups/admin', {'permissions': []})[0], 404)
        self.assertEqual(self.call('PUT', 'api/admin/groups/intern', {'permissions': ['fly']})[0], 400)
        admin = self.cookie

        def access_of_sara():
            self.cookie = sara
            found = self.call('GET', 'api/state')[1]['access']
            self.cookie = admin
            return found
        self.assertEqual(access_of_sara(), ['book'])  # deleting needs registering
        self.call('PATCH', 'api/admin/users/sara', {'overrides': {'register': True}})
        self.assertEqual(access_of_sara(), ['book', 'register', 'delete'])
        people = self.call('PATCH', 'api/admin/users/sara', {'role': 'attending'})[1]['users']
        self.assertIn({'name': 'sara', 'role': 'attending', 'overrides': {}}, people)
        self.assertEqual(len(access_of_sara()), 11)
        # an admin cannot lock themselves out
        self.assertEqual(self.call('PATCH', 'api/admin/users/boss', {'role': 'intern'})[0], 409)
        self.assertEqual(self.call('DELETE', 'api/admin/users/boss')[0], 409)
        # a new password or removal signs the person out
        self.assertEqual(self.call('PATCH', 'api/admin/users/sara', {'password': 'another password'})[0], 200)
        self.cookie = sara
        self.assertEqual(self.call('GET', 'api/state')[0], 401)
        sara, self.cookie = self.login('sara', 'another password')[1], admin
        self.assertEqual(self.call('DELETE', 'api/admin/users/sara')[0], 200)
        self.cookie = sara
        self.assertEqual(self.call('GET', 'api/state')[0], 401)
        self.assertEqual(self.call('GET', 'admin.html', raw=True)[0], 200)

    def test_accounts_from_before_groups(self):
        self.op('create', data=CASE)
        self.stop()
        db = sqlite3.connect(self.data / 'coloreg.sqlite3')
        db.executescript('ALTER TABLE users DROP COLUMN role; ALTER TABLE users DROP COLUMN overrides; DROP TABLE group_access;')
        db.close()
        self.start()
        state = self.call('GET', 'api/state')[1]
        self.assertEqual((state['role'], len(state['access']), state['cases']), ('attending', 11, [CASE]))

    def test_restore_keeps_access(self):
        self.op('create', data=CASE)
        self.users('add', 'int', 'intern')
        self.assertEqual(self.backup('run').returncode, 0)
        name = sorted(p.name for p in self.backups.iterdir() if p.is_dir())[-1]
        self.sign_in('boss', 'admin')
        self.call('PUT', 'api/admin/groups/intern', {'permissions': ['report']})
        self.call('PATCH', 'api/admin/users/dr.a', {'role': 'intern'})
        self.stop()
        # the backup may also come from before there were groups
        db = sqlite3.connect(self.backups / name / 'coloreg.sqlite3')
        db.executescript('ALTER TABLE users DROP COLUMN role; ALTER TABLE users DROP COLUMN overrides; DROP TABLE group_access;')
        db.close()
        done = self.backup('restore', name)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.start()
        self.cookie = self.login()[1]
        state = self.call('GET', 'api/state')[1]
        self.assertEqual((state['role'], state['access'], state['cases']), ('intern', ['report'], [CASE]))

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
        self.users('add', 'later', 'attending')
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
