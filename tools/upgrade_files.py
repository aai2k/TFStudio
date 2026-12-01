"""Hash saved content without following symlinks or Windows junctions."""

import hashlib
import json
import os
import stat

NATIVE_PREDECESSOR = "2.2.0"


def newer_than(candidate, previous):
    return tuple(map(int, candidate.split("."))) > tuple(map(int, previous.split(".")))


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def entry(path):
    try:
        attrs = path.lstat()
    except FileNotFoundError:
        return "missing"
    if stat.S_ISLNK(attrs.st_mode) or getattr(attrs, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        return "link " + os.readlink(path)
    if stat.S_ISDIR(attrs.st_mode):
        return "directory"
    return sha256(path)


def snapshot(paths):
    """Index pre-existing files, links and empty directories."""
    result = {}
    pending = list(paths)
    while pending:
        path = pending.pop()
        kind = entry(path)
        if kind == "missing":
            raise FileNotFoundError(path)
        result[path] = kind
        if kind == "directory":
            pending.extend(path.iterdir())
    return result


def verify(before):
    changed = {}
    for path, digest in before.items():
        actual = entry(path)
        if actual != digest:
            changed[str(path)] = (digest, actual)
    if changed:
        raise AssertionError("Pre-existing user entries changed: " + json.dumps(changed, ensure_ascii=True))
    return {"entries": len(before), "files": sum(len(digest) == 64 for digest in before.values())}
