import json
import threading
import uuid

from fastapi import HTTPException

from .config import DATA

_PATH = DATA / "library.json"
_LOCK = threading.Lock()


def _read():
    if not _PATH.exists():
        return {"folders": [], "assignments": {}}
    return json.loads(_PATH.read_text(encoding="utf-8"))


def _write(library):
    temporary = _PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(library, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(_PATH)


def read_library():
    with _LOCK:
        return _read()


def create_folder(name: str):
    name = name.strip()
    if not name:
        raise HTTPException(400, "Escribe un nombre para la carpeta.")
    with _LOCK:
        library = _read()
        if any(folder["name"].casefold() == name.casefold() for folder in library["folders"]):
            raise HTTPException(409, "Ya existe una carpeta con ese nombre.")
        folder = {"id": uuid.uuid4().hex[:12], "name": name}
        library["folders"].append(folder)
        _write(library)
    return folder


def assign_jobs(ids: list[str], folder_id: str | None):
    with _LOCK:
        library = _read()
        assignments = library["assignments"]
        if folder_id is None:
            if not any(job_id in assignments for job_id in ids):
                return
            for job_id in ids:
                assignments.pop(job_id, None)
        else:
            if not any(folder["id"] == folder_id for folder in library["folders"]):
                raise HTTPException(404, "No se encontró la carpeta.")
            assignments.update(dict.fromkeys(ids, folder_id))
        _write(library)
