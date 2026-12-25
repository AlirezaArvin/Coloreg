"""Backups: python3 server/backup.py run | list | verify [name] | restore <name>

Each backup is a complete folder (database + files). Files that have not changed are
hard-linked to the previous backup, so extra backups take little space.
"""
import hashlib
import os
import shutil
import sqlite3
import sys
import time
import traceback
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

import db as store
import system

KEEP = max(1, int(os.environ.get('COLOREG_KEEP_BACKUPS', '30')))
EVERY = 24 * 3600


def all_backups():
    if not store.BACKUPS.is_dir():
        return []
    return sorted(p for p in store.BACKUPS.iterdir() if p.is_dir() and p.name[:1].isdigit() and not p.name.endswith('.partial'))


def newest():
    found = all_backups()
    return found[-1] if found else None


def sha256(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def verify(folder):
    """Return a list of problems; empty means the backup can be restored."""
    if not (folder / store.DB_NAME).is_file():
        return ['database is missing']
    db = sqlite3.connect(f'file:{folder / store.DB_NAME}?mode=ro&immutable=1', uri=True)
    try:
        result = db.execute('PRAGMA integrity_check').fetchone()[0]
        problems = [] if result == 'ok' else [f'database: {result}']
        for file_id, digest in db.execute('SELECT id, sha256 FROM files'):
            path = store.blob_path(file_id, folder / 'files')
            if not path.is_file():
                problems.append(f'file {file_id} is missing')
            elif sha256(path) != digest:
                problems.append(f'file {file_id} is damaged')
        return problems
    except sqlite3.DatabaseError as e:
        return [f'database: {e}']
    finally:
        db.close()


def run():
    """Make one backup and return (folder, problems)."""
    store.prepare()
    with (store.BACKUPS / '.lock').open('w') as lock:
        system.lock(lock, wait=True)
        previous = newest()
        name = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
        partial = store.BACKUPS / f'{name}.partial'
        (partial / 'files').mkdir(parents=True, mode=0o700)

        source, target = store.connect(), sqlite3.connect(partial / store.DB_NAME)
        try:
            source.backup(target)
            target.execute('PRAGMA journal_mode = DELETE')
            target.execute('DELETE FROM sessions')
            target.commit()
            rows = target.execute('SELECT id, sha256 FROM files').fetchall()
        finally:
            target.close()
            source.close()

        for file_id, digest in rows:
            copy = store.blob_path(file_id, partial / 'files')
            old = previous and store.blob_path(file_id, previous / 'files')
            if old and old.is_file() and sha256(old) == digest:
                os.link(old, copy)
            elif store.blob_path(file_id).is_file():
                shutil.copyfile(store.blob_path(file_id), copy)
        problems = verify(partial)
        for path in (partial / 'files').iterdir():
            with path.open('r+b') as f:  # Windows only syncs files opened for writing
                os.fsync(f.fileno())
        with (partial / store.DB_NAME).open('r+b') as f:
            os.fsync(f.fileno())
        final = store.BACKUPS / (f'{name}-damaged' if problems else name)
        partial.rename(final)
        system.sync_folder(store.BACKUPS)

        # Old backups are only removed after a good new one
        if not problems:
            for old in all_backups()[:-KEEP]:
                shutil.rmtree(old)
            for stale in store.BACKUPS.glob('*.partial'):
                shutil.rmtree(stale)
            sweep()
        return final, problems


def sweep():
    """Remove stored bytes of deleted files, and forget old operation ids."""
    with store.write() as db:
        known = {r['id'] for r in db.execute('SELECT id FROM files')}
        for path in (store.DATA / 'files').iterdir():
            if path.name not in known:
                try:
                    path.unlink()
                except PermissionError:
                    if not system.WINDOWS:
                        raise
                    # someone is downloading it; the next backup removes it
        db.execute('DELETE FROM applied_ops WHERE at < ?', (time.time() - 90 * 86400,))


def daily():
    """Runs inside the server: a backup whenever the newest one is a day old."""
    while True:
        try:
            last = newest()
            if not last or time.time() - last.stat().st_ctime >= EVERY:
                folder, problems = run()
                print(f'backup {folder.name}: {"; ".join(problems) or "ok"}', file=sys.stderr, flush=True)
        except Exception:
            traceback.print_exc()
        time.sleep(600)


def restore(name):
    folder = store.BACKUPS / name
    if folder not in all_backups():
        sys.exit(f'No backup named {name}')
    store.DATA.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (store.DATA / 'server.lock').open('w') as lock:
        try:
            system.lock(lock)
        except BlockingIOError:
            sys.exit('Stop the server first.')
        problems = verify(folder)
        if problems:
            sys.exit('This backup is damaged:\n' + '\n'.join(problems))
        fresh = store.DATA.with_name(f'{store.DATA.name}.restoring')
        if fresh.exists():
            shutil.rmtree(fresh)
        shutil.copytree(folder, fresh)  # real copies: later changes never touch the backup
        db = sqlite3.connect(fresh / store.DB_NAME)
        db.execute("UPDATE meta SET value = ? WHERE key = 'epoch'", (int(time.time() * 1000),))
        db.commit()
        # Accounts and access stay as they are now, so a restore cannot bring back a removed one or an old password
        if (store.DATA / store.DB_NAME).is_file():
            try:
                with closing(store.connect()) as now:
                    store.update_schema(now)
                    accounts = [tuple(r) for r in now.execute('SELECT name, salt, hash, role, overrides FROM users')]
                    groups = [tuple(r) for r in now.execute('SELECT role, permissions FROM group_access')]
            except sqlite3.DatabaseError:
                print('The current accounts could not be read; accounts come from the backup. Check: server/users.py list')
            else:
                store.update_schema(db)
                db.execute('DELETE FROM users')
                db.execute('DELETE FROM group_access')
                db.executemany('INSERT INTO users (name, salt, hash, role, overrides) VALUES (?, ?, ?, ?, ?)', accounts)
                db.executemany('INSERT INTO group_access VALUES (?, ?)', groups)
                db.commit()
        db.close()
        aside = store.DATA.with_name(f'{store.DATA.name}.before-restore-{int(time.time())}')
        if system.WINDOWS:
            lock.close()  # a folder with an open file in it cannot be renamed
        store.DATA.rename(aside)
        fresh.rename(store.DATA)
    print(f'Restored {name}. The previous data is kept in {aside}')


def main():
    os.umask(0o077)
    command, *rest = sys.argv[1:] or ['help']
    if command == 'run':
        folder, problems = run()
        print(f'{folder}: {"; ".join(problems) or "ok"}')
        sys.exit(bool(problems))
    elif command == 'list':
        print('\n'.join(p.name for p in all_backups()) or 'No backups yet')
    elif command == 'verify':
        folder = store.BACKUPS / rest[0] if rest else newest()
        if not folder or folder not in all_backups():
            sys.exit('No such backup')
        problems = verify(folder)
        print(f'{folder.name}: {"; ".join(problems) or "ok"}')
        sys.exit(bool(problems))
    elif command == 'restore' and rest:
        restore(rest[0])
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
