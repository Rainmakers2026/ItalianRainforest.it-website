"""Read-only download of ONE image from Google Drive (the approved RAINFOREST RADAR cover).

Called by scripts/news.mts (`news cover <id> --drive <url|id>`). It reuses the authorisation of the
global Google Docs reader (C:/Users/charl/.rainmakers-google/google_docs_reader.py: scopes
documents.readonly + drive.readonly) through its own functions: this script never opens, prints or
copies the credential or token files. Drive is only read (files.get metadata + get_media).

Usage: python -I scripts/drive-image.py <drive file url|id> <output file outside the repository>
Prints one JSON line: {"name", "mimeType", "size", "md5", "path"}. Exit codes as the reader
(2 bad input, 3 not authenticated, 4 no permission, 5 not found, 6 API error, 7 unsafe output).
"""
import json
import re
import sys
from pathlib import Path

READER_DIR = Path("C:/Users/charl/.rainmakers-google")
sys.path.insert(0, str(READER_DIR))
import google_docs_reader as reader  # noqa: E402  (its functions only; no credential file is read here)

MAX_BYTES = 30 * 1024 * 1024
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/tiff", "image/heif", "image/heic", "image/avif"}


def file_id(value: str) -> str:
    value = value.strip()
    for pat in (r"/file/d/([A-Za-z0-9_-]{20,})", r"[?&]id=([A-Za-z0-9_-]{20,})"):
        m = re.search(pat, value)
        if m:
            return m.group(1)
    if re.fullmatch(r"[A-Za-z0-9_-]{20,}", value):
        return value
    reader.die(2, "not a Google Drive file URL or id")
    return ""


def main() -> None:
    if len(sys.argv) != 3:
        reader.die(2, "usage: drive-image.py <drive file url|id> <output file>")
    fid = file_id(sys.argv[1])
    out = Path(sys.argv[2]).resolve()
    if reader.git_root(out) is not None:
        reader.die(7, "output inside a Git repository: choose a folder outside it")
    creds = reader.get_credentials(interactive=False)
    _, drive = reader.services(creds)
    try:
        meta = drive.files().get(fileId=fid, fields="id, name, mimeType, size, md5Checksum", supportsAllDrives=True).execute()
    except reader.HttpError as err:
        reader.api_error(err, "Drive file")
        return
    mime = meta.get("mimeType", "")
    if mime not in IMAGE_TYPES:
        reader.die(2, f"not an image ({mime}): export the cover as JPEG / PNG / WebP")
    size = int(meta.get("size") or 0)
    if size > MAX_BYTES:
        reader.die(2, f"image over {MAX_BYTES // 1024 // 1024} MB")
    try:
        data = drive.files().get_media(fileId=fid, supportsAllDrives=True).execute()
    except reader.HttpError as err:
        reader.api_error(err, "Drive download")
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(data)
    print(json.dumps({"name": meta.get("name"), "mimeType": mime, "size": len(data), "md5": meta.get("md5Checksum"), "path": str(out)}))


if __name__ == "__main__":
    main()
