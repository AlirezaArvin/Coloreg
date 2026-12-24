"""Web server: python3 server/app.py  (settings: see server/README.md)"""
import fcntl
import hashlib
import json
import mimetypes
import os
import shutil
import sys
import threading
import time
import traceback
import uuid
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import backup
import db as store
import users
from db import Problem

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ('css', 'js', 'vendor')  # nothing else in the project folder is served
HOST = os.environ.get('COLOREG_HOST', '127.0.0.1')
PORT = int(os.environ.get('COLOREG_PORT', '8770'))
# Names this server answers to; stops other web sites from reaching it through a visitor's browser
NAMES = {n.strip().lower() for n in os.environ.get('COLOREG_NAMES', 'localhost,127.0.0.1').split(',') if n.strip()}
MAX_JSON = 5 * 1024 * 1024
MAX_FILE = int(os.environ.get('COLOREG_MAX_FILE_MB', '200')) * 1024 * 1024
MAX_PAGES = 5000
COOKIE = 'coloreg_session'
# Login switched off: anyone who can open the site can read, change and delete everything
OPEN = os.environ.get('COLOREG_OPEN') == '1'

mimetypes.add_type('text/javascript', '.js')
mimetypes.add_type('text/javascript', '.mjs')
mimetypes.add_type('font/woff2', '.woff2')


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 120

    def log_message(self, form, *args):
        sys.stderr.write(f'{self.log_date_time_string()} {form % args}\n')

    def reply(self, status, body=b'', kind='application/json; charset=utf-8', extra=()):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.head(status, len(body), kind, extra)
        self.wfile.write(body)

    def head(self, status, length, kind, extra=()):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(length))
        self.send_header('X-Content-Type-Options', 'nosniff')
        for name, value in extra:
            self.send_header(name, value)
        if self.close_connection:
            self.send_header('Connection', 'close')
        self.end_headers()

    def length(self, limit):
        try:
            size = int(self.headers.get('Content-Length', ''))
        except ValueError:
            raise Problem(411, 'length required')
        if size < 0 or size > limit:
            raise Problem(413, 'too large')
        return size

    def json_body(self, limit=MAX_JSON):
        size = self.length(limit)
        raw = self.rfile.read(size)
        self.unread = False
        try:
            return json.loads(raw)
        except ValueError:
            raise Problem(400, 'bad json')

    def token(self):
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', '')).get(COOKIE)
        except CookieError:
            return None
        return cookie and cookie.value

    def cookie(self, value, age):
        # nginx reports whether the visitor came over HTTPS
        secure = '; Secure' if self.headers.get('X-Forwarded-Proto') == 'https' else ''
        return 'Set-Cookie', f'{COOKIE}={value}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict{secure}'

    def login(self):
        body = self.json_body(4096)
        if not isinstance(body, dict):
            raise Problem(400, 'bad login')
        # only nginx can reach this server, and it always sets this header itself
        address = self.headers.get('X-Real-IP') or self.client_address[0]
        try:
            token = users.login(body.get('name'), body.get('password'), address)
        except Problem as problem:
            self.log_message('login refused (%s) for %s', problem, address)
            raise
        self.reply(200, {'ok': True}, extra=[('Cache-Control', 'no-store'), self.cookie(token, users.LONGEST)])

    def handle_request(self):
        self.unread = self.command != 'GET'
        try:
            name = self.headers.get('Host', '').rsplit(':', 1)[0].lower()
            if name not in NAMES:
                raise Problem(403, 'unknown host name')
            # Browsers cannot send this header from another site without permission
            if self.command != 'GET' and self.headers.get('X-Coloreg') != '1':
                raise Problem(403, 'missing header')
            url = urlsplit(self.path)
            parts = [unquote(p) for p in url.path.split('/') if p]
            if parts[:1] == ['api']:
                self.api(parts[1:], parse_qs(url.query))
            elif self.command == 'GET':
                self.static(parts)
            else:
                raise Problem(404, 'not found')
        except Problem as problem:
            self.close_connection = self.close_connection or self.unread
            self.reply(problem.status, {'error': str(problem)}, extra=[('Cache-Control', 'no-store')])
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True
        except Exception:
            traceback.print_exc()
            self.close_connection = True
            try:
                self.reply(500, {'error': 'server error'})
            except OSError:
                pass

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = handle_request

    def api(self, parts, query):
        fresh = [('Cache-Control', 'no-store')]
        if (self.command, parts) == ('GET', ['health']):
            self.reply(200, {'ok': True}, extra=fresh)
            return
        if (self.command, parts) == ('POST', ['login']):
            self.login()
            return
        # Everything below needs a signed-in user
        user = '' if OPEN else users.session_user(self.token())
        if user is None:
            raise Problem(401, 'sign in')
        match (self.command, *parts):
            case ('GET', 'state'):
                try:
                    since, epoch = (int(query.get(k, ['0'])[0]) for k in ('since', 'epoch'))
                except ValueError:
                    raise Problem(400, 'bad since')
                self.reply(200, {**store.state(since, epoch), 'user': user}, extra=fresh)
            case ('POST', 'logout'):
                self.json_body(4096)
                users.logout(self.token())
                self.reply(200, {'ok': True}, extra=[*fresh, self.cookie('', 0)])
            case ('POST', 'ops'):
                self.reply(200, {'case': store.apply_op(self.json_body())}, extra=fresh)
            case ('GET', 'cases', case_id, 'pages'):
                self.reply(200, store.list_pages(case_id), extra=fresh)
            case ('GET', 'files', file_id):
                self.send_blob(file_id)
            case ('PUT', 'files', file_id):
                self.receive(store.check_id(file_id))
            case ('PATCH', 'pages', page_id):
                self.rotate(store.check_id(page_id))
            case ('DELETE', 'pages', page_id):
                self.length(0) if self.headers.get('Content-Length') else None
                self.unread = False
                self.remove_page(store.check_id(page_id))
            case _:
                raise Problem(404, 'not found')

    def static(self, parts):
        path = (ROOT / 'index.html') if parts in ([], ['index.html']) else ROOT.joinpath(*parts).resolve()
        allowed = path == ROOT / 'index.html' or any(path.is_relative_to(ROOT / p) for p in PUBLIC)
        if not allowed or not path.is_file():
            raise Problem(404, 'not found')
        kind = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
        if kind.startswith('text/'):
            kind += '; charset=utf-8'
        self.reply(200, path.read_bytes(), kind, [('Cache-Control', 'no-cache')])

    def send_blob(self, file_id):
        path = store.blob_path(file_id)
        db = store.connect()
        try:
            known = db.execute('SELECT 1 FROM files WHERE id = ?', (file_id,)).fetchone()
        finally:
            db.close()
        if not known or not path.is_file():
            raise Problem(404, 'not found')
        with path.open('rb') as source:
            # Uploaded content is never shown as a page of this site
            self.head(200, os.fstat(source.fileno()).st_size, 'application/octet-stream',
                      [('Cache-Control', 'no-store'), ('Content-Disposition', 'attachment')])
            shutil.copyfileobj(source, self.wfile, 1024 * 1024)

    def receive(self, file_id):
        """Body: one line of JSON {caseId, name, pdf, pages: [...]}, then the file's bytes."""
        left = self.length(MAX_FILE + MAX_JSON)
        line = self.rfile.readline(min(left, MAX_JSON))
        left -= len(line)
        try:
            info = json.loads(line)
            case_id, name, pdf = store.check_id(info['caseId']), str(info['name'])[:255], bool(info['pdf'])
            pages = [(store.check_id(p['id']), int(p['number']), str(p['section'])[:32], int(p['rotation']) % 360, float(p['order']))
                     for p in info['pages']]
        except (ValueError, KeyError, TypeError):
            raise Problem(400, 'bad file details')
        if not line.endswith(b'\n') or not 1 <= len(pages) <= MAX_PAGES:
            raise Problem(400, 'bad file details')
        if not 0 < left <= MAX_FILE:
            raise Problem(413, 'bad file size')
        size, digest = left, hashlib.sha256()
        temporary = store.DATA / 'tmp' / uuid.uuid4().hex
        try:
            with temporary.open('wb') as target:
                while left:
                    chunk = self.rfile.read(min(left, 1024 * 1024))
                    if not chunk:
                        raise ConnectionResetError
                    left -= len(chunk)
                    digest.update(chunk)
                    target.write(chunk)
                self.unread = False
                target.flush()
                os.fsync(target.fileno())
            with store.write() as db:
                if not db.execute('SELECT 1 FROM cases WHERE id = ?', (case_id,)).fetchone():
                    raise Problem(410, 'case not found')
                known = db.execute('SELECT sha256 FROM files WHERE id = ?', (file_id,)).fetchone()
                if known and known['sha256'] != digest.hexdigest():
                    raise Problem(409, 'file id is taken')
                if not known:
                    temporary.replace(store.blob_path(file_id))
                    backup.sync_folder(store.DATA / 'files')
                    db.execute('INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?)',
                               (file_id, case_id, name, pdf, size, digest.hexdigest(), time.time()))
                    db.executemany('INSERT INTO pages VALUES (?, ?, ?, ?, ?, ?, ?)',
                                   [(p[0], file_id, case_id, *p[1:]) for p in pages])
                    store.next_rev(db)
        finally:
            temporary.unlink(missing_ok=True)
        self.reply(200, {'ok': True})

    def rotate(self, page_id):
        body = self.json_body()
        rotation = body.get('rotation') if isinstance(body, dict) else None
        if rotation not in (0, 90, 180, 270):
            raise Problem(400, 'bad rotation')
        with store.write() as db:
            if not db.execute('UPDATE pages SET rotation = ? WHERE id = ?', (rotation, page_id)).rowcount:
                raise Problem(404, 'not found')
            store.next_rev(db)
        self.reply(200, {'ok': True})

    def remove_page(self, page_id):
        # The stored bytes are removed later, by the backup job
        with store.write() as db:
            row = db.execute('SELECT file_id FROM pages WHERE id = ?', (page_id,)).fetchone()
            if row:
                db.execute('DELETE FROM pages WHERE id = ?', (page_id,))
                db.execute('DELETE FROM files WHERE id = ? AND NOT EXISTS (SELECT 1 FROM pages WHERE file_id = ?)',
                           (row['file_id'], row['file_id']))
                store.next_rev(db)
        self.reply(200, {'ok': True})


class Server(ThreadingHTTPServer):
    daemon_threads = True


def main():
    os.umask(0o077)
    store.prepare()
    # Held while running, so that a restore cannot replace data under a live server
    lock = (store.DATA / 'server.lock').open('w')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit('Another server is already using this data folder.')
    for leftover in (store.DATA / 'tmp').iterdir():
        leftover.unlink()
    server = Server((HOST, PORT), Handler)
    threading.Thread(target=backup.daily, daemon=True).start()
    print(f'http://{HOST}:{PORT}  data: {store.DATA}  backups: {store.BACKUPS}', flush=True)
    if HOST not in ('127.0.0.1', 'localhost', '::1'):
        print('WARNING: passwords and patient data travel unencrypted unless HTTPS is in front of this address.', flush=True)
    if OPEN:
        print('WARNING: login is switched off (COLOREG_OPEN=1). Anyone with the link can read and delete patient data.', flush=True)
    elif not users.count():
        print('No accounts yet, so nobody can sign in: python3 server/users.py add NAME', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
