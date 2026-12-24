"""Accounts: python3 server/users.py list | add NAME | password NAME | remove NAME

add and password ask for the password (or read it from standard input).
Changing a password or removing an account signs that person out everywhere.
"""
import getpass
import hashlib
import hmac
import os
import re
import secrets
import sys
import threading
import time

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
    """The name of the signed-in user, or None."""
    if not token:
        return None
    now, key = time.time(), token_hash(token)
    db = store.connect()
    try:
        row = db.execute('SELECT user, created_at, seen_at FROM sessions WHERE token = ?', (key,)).fetchone()
        if not row or now - row['seen_at'] > IDLE or now - row['created_at'] > LONGEST:
            return None
        if now - row['seen_at'] > 300:
            db.execute('UPDATE sessions SET seen_at = ? WHERE token = ?', (now, key))
        return row['user']
    finally:
        db.close()


def logout(token):
    if token:
        with store.write() as db:
            db.execute('DELETE FROM sessions WHERE token = ?', (token_hash(token),))


def count():
    db = store.connect()
    try:
        return db.execute('SELECT count(*) FROM users').fetchone()[0]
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


def main():
    os.umask(0o077)
    command, *rest = sys.argv[1:] or ['help']
    name = rest[0].strip().lower() if rest else ''
    if command not in ('list', 'add', 'password', 'remove') or (command != 'list' and not NAME.fullmatch(name)):
        sys.exit(__doc__)
    store.prepare()
    if command == 'list':
        db = store.connect()
        print('\n'.join(r['name'] for r in db.execute('SELECT name FROM users ORDER BY name')) or 'No accounts yet')
        return
    if command == 'remove':
        with store.write() as db:
            if not db.execute('DELETE FROM users WHERE name = ?', (name,)).rowcount:
                sys.exit(f'No account named {name}')
        print(f'Removed {name}')
        return
    password, salt = ask_password(), secrets.token_bytes(16)
    digest = hash_password(password, salt)
    with store.write() as db:
        exists = db.execute('SELECT 1 FROM users WHERE name = ?', (name,)).fetchone()
        if command == 'add' and exists:
            sys.exit(f'{name} already exists')
        if command == 'password' and not exists:
            sys.exit(f'No account named {name}')
        db.execute('DELETE FROM sessions WHERE user = ?', (name,))
        db.execute('INSERT INTO users VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET salt = excluded.salt, hash = excluded.hash',
                   (name, salt, digest))
    print(f'Saved {name}')


if __name__ == '__main__':
    main()
