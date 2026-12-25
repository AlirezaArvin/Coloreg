# Server

Python 3.12 standard library and SQLite; nothing to install. Runs on Linux, macOS and Windows.

    python3 server/app.py            # http://127.0.0.1:8770
    python3 server/test_server.py    # tests

On Windows, type `python` if `python3` is not found.

It listens on this machine only. nginx in front provides HTTPS (see `deploy/nginx-api.conf`).

## Accounts

Nothing can be read without signing in. There is no record of who changed what.

Every person belongs to one group: attending (اتند), resident (رزیدنت) or intern (اینترن). An admin manages people at
`/admin.html` and never sees patients. The admin sets what each group may do, and exceptions for one person.
At first attendings can do everything; residents and interns have the patient file, surgery report, follow-up
and admission pages, but not the surgery notebook. The rules are in `access.py`; the server checks every request against them.
Accounts from before there were groups become attendings.

The first admin is made here; the rest can be done in the browser.

    python3 server/users.py add NAME ROLE    # attending, resident, intern or admin; asks for a password, at least 10 characters
    python3 server/users.py role NAME ROLE   # also clears that person's exceptions
    python3 server/users.py password NAME    # change it; signs that person out everywhere
    python3 server/users.py remove NAME
    python3 server/users.py list

People are signed out after 12 hours without use, and after 7 days in any case. Eight wrong passwords for one name
block it for that network address for 15 minutes.

### Switching login off and on

`COLOREG_OPEN=1` turns login off: anyone with the link can read, change and delete everything, whatever the groups say.
Accounts are kept, and managing them still needs an admin.

    # off
    sudo mkdir -p /etc/systemd/system/coloreg.service.d
    printf '[Service]\nEnvironment=COLOREG_OPEN=1\n' | sudo tee /etc/systemd/system/coloreg.service.d/open.conf
    sudo systemctl daemon-reload && sudo systemctl restart coloreg

    # on again
    sudo rm /etc/systemd/system/coloreg.service.d/open.conf
    sudo systemctl daemon-reload && sudo systemctl restart coloreg

## Settings

| Setting | Default | |
|---|---|---|
| `COLOREG_DATA` | `~/coloreg-data` | database and uploaded files |
| `COLOREG_BACKUPS` | `~/coloreg-backups` | backups |
| `COLOREG_KEEP_BACKUPS` | `30` | how many to keep |
| `COLOREG_HOST`, `COLOREG_PORT` | `127.0.0.1`, `8770` | address |
| `COLOREG_NAMES` | `localhost,127.0.0.1` | host names the server answers to |
| `COLOREG_MAX_FILE_MB` | `200` | largest upload |

## Backups

The running server makes one a day: a full, checked copy of the database and files.

    python3 server/backup.py run
    python3 server/backup.py list
    python3 server/backup.py verify [NAME]
    python3 server/backup.py restore NAME    # stop the server first; current data is kept aside

Backups are on the same disk and are not encrypted. Copy `~/coloreg-backups` to another machine as well
(`rsync -aH`), or a disk failure loses both. A restore keeps the current accounts and their access, and signs everyone out. Deleted patients remain in backups until those expire.

## How saving works

The browser puts each change in a queue in `localStorage`, then sends it. Changes survive a lost connection
or a closed tab and are sent the next time the app is open. Only changed fields are sent, so two people can edit
different fields of one patient; for the same field, the last save wins. Other devices see changes within 10 seconds.
