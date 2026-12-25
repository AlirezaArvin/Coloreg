"""The few things that differ between Windows and Linux/macOS."""
import os
import time

WINDOWS = os.name == 'nt'

if WINDOWS:
    import msvcrt
else:
    import fcntl


def lock(file, wait=False):
    """Lock an open file until it is closed. Raises BlockingIOError if it is taken and wait is False."""
    if not WINDOWS:
        fcntl.flock(file, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
        return
    while True:
        try:
            file.seek(0)
            msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            return
        except PermissionError:
            if not wait:
                raise BlockingIOError('locked') from None
        time.sleep(0.1)


def sync_folder(path):
    """Make renames in a folder survive a power cut. Windows has no way to do this for a folder."""
    if WINDOWS:
        return
    handle = os.open(path, os.O_RDONLY)
    try:
        os.fsync(handle)
    finally:
        os.close(handle)
