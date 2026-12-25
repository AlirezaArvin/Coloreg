"""Database, file paths and case operations. Standard library only."""
import json
import os
import re
import sqlite3
import time
from pathlib import Path

DATA = Path(os.environ.get('COLOREG_DATA', Path.home() / 'coloreg-data'))
BACKUPS = Path(os.environ.get('COLOREG_BACKUPS', Path.home() / 'coloreg-backups'))
DB_NAME = 'coloreg.sqlite3'

ID = re.compile(r'[A-Za-z0-9_-]{1,64}')
DATE = re.compile(r'\d{4}-\d{2}-\d{2}')

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO meta VALUES ('rev', 0);
INSERT OR IGNORE INTO meta VALUES ('epoch', CAST(strftime('%s') AS INTEGER));
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY, doc TEXT NOT NULL, rev INTEGER NOT NULL, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS deleted_cases (id TEXT PRIMARY KEY, rev INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS applied_ops (id TEXT PRIMARY KEY, at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  name TEXT NOT NULL, pdf INTEGER NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY, file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  number INTEGER NOT NULL, section TEXT NOT NULL, rotation INTEGER NOT NULL, ord REAL NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  name TEXT PRIMARY KEY, salt BLOB NOT NULL, hash BLOB NOT NULL, role TEXT NOT NULL, overrides TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS group_access (role TEXT PRIMARY KEY, permissions TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(name) ON DELETE CASCADE,
  created_at REAL NOT NULL, seen_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS files_case ON files(case_id);
CREATE INDEX IF NOT EXISTS pages_case ON pages(case_id);
CREATE INDEX IF NOT EXISTS pages_file ON pages(file_id);
"""


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def prepare():
    for folder in (DATA, DATA / 'files', DATA / 'tmp', BACKUPS):
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    db = connect()
    db.execute('PRAGMA journal_mode = WAL')
    update_schema(db)
    db.close()


def update_schema(db):
    db.executescript(SCHEMA)
    if 'role' not in {r[1] for r in db.execute('PRAGMA table_info(users)')}:
        # accounts from before there were groups could do everything, and still can
        db.execute("ALTER TABLE users ADD COLUMN overrides TEXT NOT NULL DEFAULT '{}'")
        db.execute("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'attending'")


def connect():
    db = sqlite3.connect(DATA / DB_NAME, timeout=15, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys = ON')
    db.execute('PRAGMA synchronous = FULL')
    return db


class write:
    """One write transaction: commits on success, rolls back on any error."""

    def __enter__(self):
        self.db = connect()
        self.db.execute('BEGIN IMMEDIATE')
        return self.db

    def __exit__(self, kind, *_):
        try:
            self.db.execute('ROLLBACK' if kind else 'COMMIT')
        finally:
            self.db.close()


def check_id(value):
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise Problem(400, 'bad id')
    return value


def blob_path(file_id, root=None):
    return (root or DATA / 'files') / check_id(file_id)


def next_rev(db):
    db.execute("UPDATE meta SET value = value + 1 WHERE key = 'rev'")
    return current_rev(db)


def current_rev(db):
    return db.execute("SELECT value FROM meta WHERE key = 'rev'").fetchone()[0]


def check_case(doc, case_id):
    if not (isinstance(doc, dict) and doc.get('id') == case_id and isinstance(doc.get('name'), str)
            and isinstance(doc.get('date'), str) and DATE.fullmatch(doc['date'])):
        raise Problem(400, 'bad case')


def apply_change(doc, change):
    """Set or delete one value. A path step is a key, or {"id": x} for the list item with that id.

    Small changes (not whole records) keep two people editing one patient from erasing each other.
    """
    path = change.get('path')
    if not isinstance(path, list) or not path:
        raise Problem(400, 'bad path')
    delete = bool(change.get('delete'))
    node = doc
    for i, step in enumerate(path):
        last = i == len(path) - 1
        if isinstance(step, dict):
            if not isinstance(node, list):
                raise Problem(400, 'path is not a list')
            at = next((n for n, x in enumerate(node) if isinstance(x, dict) and x.get('id') == step.get('id')), None)
            if last:
                if delete:
                    if at is not None:
                        node.pop(at)
                elif at is None:
                    node.append(change.get('value'))
                else:
                    node[at] = change.get('value')
                return
            if at is None:  # the item was deleted by someone else
                return
            node = node[at]
        elif isinstance(step, str):
            if not isinstance(node, dict):
                raise Problem(400, 'path is not an object')
            if last:
                if delete:
                    node.pop(step, None)
                else:
                    node[step] = change.get('value')
                return
            wanted = list if isinstance(path[i + 1], dict) else dict
            if not isinstance(node.get(step), wanted):
                if delete:
                    return
                node[step] = wanted()
            node = node[step]
        else:
            raise Problem(400, 'bad path')


def apply_op(op):
    """Apply one queued operation. Repeating an operation id has no effect."""
    if not isinstance(op, dict):
        raise Problem(400, 'bad operation')
    op_id, case_id, kind = check_id(op.get('id')), check_id(op.get('caseId')), op.get('kind')
    with write() as db:
        row = db.execute('SELECT doc FROM cases WHERE id = ?', (case_id,)).fetchone()
        doc = json.loads(row['doc']) if row else None
        if db.execute('SELECT 1 FROM applied_ops WHERE id = ?', (op_id,)).fetchone():
            return doc
        db.execute('INSERT INTO applied_ops VALUES (?, ?)', (op_id, time.time()))
        if kind == 'create':
            if doc is not None:  # restoring a backup never overwrites an existing patient
                return doc
            doc = op.get('data')
        elif kind == 'update':
            if doc is None:
                raise Problem(410, 'case was deleted')
            changes = op.get('changes')
            if not isinstance(changes, list):
                raise Problem(400, 'bad changes')
            for change in changes:
                if not isinstance(change, dict):
                    raise Problem(400, 'bad change')
                apply_change(doc, change)
        elif kind == 'delete':
            if doc is not None:
                db.execute('DELETE FROM cases WHERE id = ?', (case_id,))
                db.execute('INSERT OR REPLACE INTO deleted_cases VALUES (?, ?)', (case_id, next_rev(db)))
            return None
        else:
            raise Problem(400, 'bad kind')
        check_case(doc, case_id)
        db.execute('DELETE FROM deleted_cases WHERE id = ?', (case_id,))
        db.execute('INSERT INTO cases VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET '
                   'doc = excluded.doc, rev = excluded.rev, updated_at = excluded.updated_at',
                   (case_id, json.dumps(doc, ensure_ascii=False), next_rev(db), time.time()))
        return doc


def state(since, epoch):
    db = connect()
    try:
        db.execute('BEGIN')  # one consistent view
        rev = current_rev(db)
        # The epoch changes when a backup is restored; browsers must then load everything again
        current = db.execute("SELECT value FROM meta WHERE key = 'epoch'").fetchone()[0]
        full = since <= 0 or since > rev or epoch != current
        after = 0 if full else since
        return {
            'rev': rev, 'epoch': current, 'full': full,
            'cases': [json.loads(r['doc']) for r in db.execute('SELECT doc FROM cases WHERE rev > ? ORDER BY rowid', (after,))],
            'deleted': [] if full else [r['id'] for r in db.execute('SELECT id FROM deleted_cases WHERE rev > ?', (after,))],
            'withFiles': [r[0] for r in db.execute('SELECT DISTINCT case_id FROM pages')],
        }
    finally:
        db.close()


def list_pages(case_id):
    db = connect()
    try:
        return [{'id': r['id'], 'caseId': r['case_id'], 'fileId': r['file_id'], 'number': r['number'], 'pdf': bool(r['pdf']),
                 'name': r['name'], 'section': r['section'], 'rotation': r['rotation'], 'order': r['ord']}
                for r in db.execute('SELECT p.*, f.name, f.pdf FROM pages p JOIN files f ON f.id = p.file_id '
                                    'WHERE p.case_id = ? ORDER BY p.ord, p.number', (check_id(case_id),))]
    finally:
        db.close()
