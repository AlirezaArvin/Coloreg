"""Accounts: python3 server/users.py list | add NAME ROLE | role NAME ROLE | password NAME | remove NAME

ROLE is attending, resident, intern or admin. An admin can do all of this in the browser too, at /admin.html

add and password ask for the password (or read it from standard input).
Changing a password or removing an account signs that person out everywhere.
"""
import getpass
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import threading
import time

import access
import db as store
from db import Problem

IDLE = 12 * 3600        # signed out after this long without use
LONGEST = 7 * 86400     # and after this long in any case
MIN_LENGTH = 10
WINDOW = 15 * 60        # failed attempts are counted over this time
MAX_SAME_NAME, MAX_SAME_ADDRESS = 8, 30
NAME = re.compile(r'[\w.-]{1,40}')

hashing = threading.Semaphore(4)  # each password check needs 16 MB
failures = {}
failures_lock = threading.Lock()


def hash_password(password, salt):
    with hashing:
        return hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def recent_failures(key, now):
    failures[key] = [t for t in failures.get(key, ()) if now - t < WINDOW]
    return failures[key]


def login(name, password, address):
    """Return a new session token, or raise Problem 401 / 429."""
    if not isinstance(name, str) or not isinstance(password, str) or len(password) > 200:
        raise Problem(400, 'bad login')
    name = name.strip().lower()[:40]
    keys = ((address, name), (address,))
    now = time.time()
    with failures_lock:
        for key in [k for k, times in failures.items() if now - times[-1] >= WINDOW]:
            del failures[key]
        for key, most in zip(keys, (MAX_SAME_NAME, MAX_SAME_ADDRESS)):
            if len(failures.get(key) or ()) and len(recent_failures(key, now)) >= most:
                raise Problem(429, 'too many attempts')
        # counted before the check, so parallel guesses cannot slip through
        for key in keys:
            failures.setdefault(key, []).append(now)
    db = store.connect()
    try:
        user = db.execute('SELECT salt, hash FROM users WHERE name = ?', (name,)).fetchone()
    finally:
        db.close()
    # unknown names take as long as known ones
    found = hash_password(password, user['salt'] if user else b'no such account!')
    if not user or not hmac.compare_digest(found, user['hash']):
        raise Problem(401, 'wrong name or password')
    with failures_lock:
        failures.pop(keys[0], None)
        if now in failures.get(keys[1], ()):
            failures[keys[1]].remove(now)
            if not failures[keys[1]]:
                del failures[keys[1]]
    token = secrets.token_urlsafe(32)
    with store.write() as db:
        db.execute('DELETE FROM sessions WHERE seen_at < ? OR created_at < ?', (now - IDLE, now - LONGEST))
        # the password may have changed since it was checked
        if not db.execute('SELECT 1 FROM users WHERE name = ? AND hash = ?', (name, user['hash'])).fetchone():
            raise Problem(401, 'wrong name or password')
        db.execute('INSERT INTO sessions VALUES (?, ?, ?, ?)', (token_hash(token), name, now, now))
    return token


def session_user(token):
    """The signed-in user as {name, role, access}, or None."""
    if not token:
        return None
    now, key = time.time(), token_hash(token)
    db = store.connect()
    try:
        row = db.execute('SELECT s.user, s.created_at, s.seen_at, u.role, u.overrides FROM sessions s JOIN users u ON u.name = s.user '
                         'WHERE s.token = ?', (key,)).fetchone()
        if not row or now - row['seen_at'] > IDLE or now - row['created_at'] > LONGEST:
            return None
        if now - row['seen_at'] > 300:
            db.execute('UPDATE sessions SET seen_at = ? WHERE token = ?', (now, key))
        return {'name': row['user'], 'role': row['role'], 'access': access.effective(db, row['role'], json.loads(row['overrides']))}
    finally:
        db.close()


def logout(token):
    if token:
        with store.write() as db:
            db.execute('DELETE FROM sessions WHERE token = ?', (token_hash(token),))


def has_admin():
    db = store.connect()
    try:
        return db.execute('SELECT 1 FROM users WHERE role = ?', (access.ADMIN,)).fetchone() is not None
    finally:
        db.close()


def ask_password():
    if not sys.stdin.isatty():
        password = sys.stdin.readline().rstrip('\n')
    else:
        password = getpass.getpass('Password: ')
        if getpass.getpass('Again: ') != password:
            sys.exit('The two passwords are different.')
    if not MIN_LENGTH <= len(password) <= 200:
        sys.exit(f'Use at least {MIN_LENGTH} characters.')
    return password


def save_password(db, name, password, role=None):
    """Add an account (role given) or change a password. Signs that person out everywhere."""
    salt = secrets.token_bytes(16)
    digest = hash_password(password, salt)
    db.execute('DELETE FROM sessions WHERE user = ?', (name,))
    if role:
        db.execute('INSERT INTO users (name, salt, hash, role) VALUES (?, ?, ?, ?)', (name, salt, digest, role))
    else:
        db.execute('UPDATE users SET salt = ?, hash = ? WHERE name = ?', (salt, digest, name))


def exists(db, name):
    return db.execute('SELECT 1 FROM users WHERE name = ?', (name,)).fetchone() is not None


# ---------- the admin panel ----------

def check_password(password):
    if not isinstance(password, str) or not MIN_LENGTH <= len(password) <= 200:
        raise Problem(400, 'bad password')
    return password


def listing():
    db = store.connect()
    try:
        people = [{'name': r['name'], 'role': r['role'], 'overrides': json.loads(r['overrides'])}
                  for r in db.execute('SELECT name, role, overrides FROM users ORDER BY name')]
        return {'users': people, 'groups': access.groups(db)}
    finally:
        db.close()


def create(body):
    name = body.get('name')
    name = name.strip().lower() if isinstance(name, str) else ''
    if not NAME.fullmatch(name):
        raise Problem(400, 'bad name')
    role, password = access.check_role(body.get('role')), check_password(body.get('password'))
    with store.write() as db:
        if exists(db, name):
            raise Problem(409, 'name is taken')
        save_password(db, name, password, role)


def change(name, body, admin):
    """Any of role, overrides and password. Admins cannot change their own role, so one always remains."""
    if 'role' in body and name == admin:
        raise Problem(409, 'own account')
    with store.write() as db:
        if not exists(db, name):
            raise Problem(404, 'not found')
        if 'role' in body:
            db.execute("UPDATE users SET role = ?, overrides = '{}' WHERE name = ?", (access.check_role(body['role']), name))
        if 'overrides' in body:
            db.execute('UPDATE users SET overrides = ? WHERE name = ?', (json.dumps(access.check_overrides(body['overrides'])), name))
        if 'password' in body:
            save_password(db, name, check_password(body['password']))


def remove(name, admin):
    if name == admin:
        raise Problem(409, 'own account')
    with store.write() as db:
        if not db.execute('DELETE FROM users WHERE name = ?', (name,)).rowcount:
            raise Problem(404, 'not found')


# ---------- the command line ----------

def main():
    os.umask(0o077)
    command, *rest = sys.argv[1:] or ['help']
    name = rest[0].strip().lower() if rest else ''
    role = rest[1] if len(rest) > 1 else None
    if (command not in ('list', 'add', 'password', 'role', 'remove') or (command != 'list' and not NAME.fullmatch(name))
            or (command in ('add', 'role') and role not in access.ROLES)):
        sys.exit(__doc__)
    store.prepare()
    if command == 'list':
        print('\n'.join(f"{u['name']}  ({u['role']})" for u in listing()['users']) or 'No accounts yet')
        return
    password = ask_password() if command in ('add', 'password') else None
    with store.write() as db:
        if command == 'add' and exists(db, name):
            sys.exit(f'{name} already exists')
        if command != 'add' and not exists(db, name):
            sys.exit(f'No account named {name}')
        if command == 'remove':
            db.execute('DELETE FROM users WHERE name = ?', (name,))
        elif command == 'role':
            db.execute("UPDATE users SET role = ?, overrides = '{}' WHERE name = ?", (role, name))
        else:
            save_password(db, name, password, role)
    print(f'Removed {name}' if command == 'remove' else f'Saved {name}')


if __name__ == '__main__':
    main()
