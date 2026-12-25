"""Who may do what: groups, the permissions of each group, and exceptions for one person.

An admin manages accounts and never receives patient data.
"""
import json

import db as store
from db import Problem

ADMIN = 'admin'
GROUPS = ('attending', 'resident', 'intern')
ROLES = (*GROUPS, ADMIN)

PERMISSIONS = ('book', 'register', 'delete', 'backup', 'file', 'file_edit', 'report', 'report_edit', 'followup', 'followup_edit',
               'admit')
NEEDS = {'delete': 'register', 'file_edit': 'file', 'report_edit': 'report', 'followup_edit': 'followup'}
NO_BOOK = tuple(p for p in PERMISSIONS if p not in ('book', 'register', 'delete', 'backup'))
DEFAULTS = {'attending': PERMISSIONS, 'resident': NO_BOOK, 'intern': NO_BOOK}

# Parts of a patient record that belong to one page; everything else is basic patient details
PARTS = {'brief': 'file', 'notes': 'file', 'report': 'report', 'followup': 'followup'}


def check_role(role):
    if role not in ROLES:
        raise Problem(400, 'bad role')
    return role


def check_permissions(names):
    if not isinstance(names, list) or any(n not in PERMISSIONS for n in names):
        raise Problem(400, 'bad permissions')
    return [p for p in PERMISSIONS if p in names]


def check_overrides(overrides):
    if not isinstance(overrides, dict) or any(k not in PERMISSIONS or not isinstance(v, bool) for k, v in overrides.items()):
        raise Problem(400, 'bad overrides')
    return overrides


def groups(db):
    saved = {r['role']: json.loads(r['permissions']) for r in db.execute('SELECT role, permissions FROM group_access')}
    return {g: [p for p in PERMISSIONS if p in saved.get(g, DEFAULTS[g])] for g in GROUPS}


def set_group(group, names):
    if group not in GROUPS:
        raise Problem(404, 'not found')
    names = check_permissions(names)
    with store.write() as db:
        db.execute('INSERT INTO group_access VALUES (?, ?) ON CONFLICT(role) DO UPDATE SET permissions = excluded.permissions',
                   (group, json.dumps(names)))


def effective(db, role, overrides):
    if role not in GROUPS:
        return []
    allowed = {p: p in groups(db)[role] for p in PERMISSIONS} | overrides
    return [p for p in PERMISSIONS if allowed[p] and allowed.get(NEEDS.get(p), True)]


def require(allowed, permission):
    if permission not in allowed:
        raise Problem(403, 'no access')


def check_op(allowed, op):
    """Refuse a queued operation the user has no permission for. Malformed ones are left for apply_op to refuse."""
    if not isinstance(op, dict):
        return
    kind = op.get('kind')
    if kind == 'delete':
        require(allowed, 'delete')
    elif kind == 'create':
        if 'backup' in allowed:  # restoring a backup file brings back whole records
            return
        require(allowed, 'register')
        data = op.get('data')
        for part, page in PARTS.items():
            if isinstance(data, dict) and data.get(part):
                require(allowed, f'{page}_edit')
    else:
        changes = op.get('changes')
        for change in changes if isinstance(changes, list) else []:
            path = change.get('path') if isinstance(change, dict) else None
            first = path[0] if isinstance(path, list) and path else None
            page = PARTS.get(first) if isinstance(first, str) else None
            require(allowed, f'{page}_edit' if page else 'register')


def visible(allowed, doc):
    """The parts of a patient record this user may see."""
    if doc is None:
        return None
    seen = {k: v for k, v in doc.items() if k not in PARTS or PARTS[k] in allowed}
    # allergies and warnings are shown on the report page too
    if 'brief' in doc and 'brief' not in seen and 'report' in allowed and isinstance(doc['brief'], dict) and doc['brief'].get('alerts'):
        seen['brief'] = {'alerts': doc['brief']['alerts']}
    return seen
