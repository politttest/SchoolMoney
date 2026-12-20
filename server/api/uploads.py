"""Uploaded files: fundraiser logos and invoices — docs/API.md "Uploads" (mock: handlers.ts 734).

The file type is detected from the content (magic bytes), never from the client's file name or
Content-Type. Stored files get a random name with the detected extension, so the client's name
never reaches the file system (no path traversal, no overwriting, no guessable URLs).
"""
import re
import uuid
from pathlib import Path

from django.conf import settings
from django.core.files.uploadedfile import UploadedFile

from .errors import validation_error
from .schemas import LIMITS

CONTENT_TYPES = {
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'svg': 'image/svg+xml',
    'pdf': 'application/pdf',
}

# One endpoint serves both forms, so the limit depends on the type: PNG/JPG/PDF can be invoices
# (INVOICE_MAX_BYTES); SVG is only accepted as a logo (LOGO_MAX_BYTES). The logo form additionally
# checks LOGO_MAX_BYTES on the client.
MAX_BYTES = {
    'png': LIMITS['INVOICE_MAX_BYTES'],
    'jpg': LIMITS['INVOICE_MAX_BYTES'],
    'pdf': LIMITS['INVOICE_MAX_BYTES'],
    'svg': LIMITS['LOGO_MAX_BYTES'],
}

STORED_NAME_RE = re.compile(r'^[0-9a-f]{32}\.(png|jpg|svg|pdf)$')

_HEAD_BYTES = 1024


def _megabytes(size: int) -> str:
    return f'{size // (1024 * 1024)} MB'


def detect_extension(head: bytes) -> str | None:
    if head.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if head.startswith(b'\xff\xd8\xff'):
        return 'jpg'
    if head.startswith(b'%PDF-'):
        return 'pdf'
    text = head.removeprefix(b'\xef\xbb\xbf').lstrip().lower()
    if text.startswith(b'<') and b'<svg' in text:
        return 'svg'
    return None


def _file_error(message: str):
    return validation_error(message, {'file': message})


def save_upload(file: UploadedFile | None) -> str:
    """Validate and store the file; return its public URL ("/uploads/<name>")."""
    if file is None:
        raise validation_error('Brak pliku', {'file': 'Dołącz plik'})
    if file.size == 0:
        raise _file_error('Plik jest pusty')

    file.seek(0)
    ext = detect_extension(file.read(_HEAD_BYTES))
    if ext is None:
        raise _file_error('Dozwolone formaty: PNG, JPG, SVG, PDF')
    if file.size > MAX_BYTES[ext]:
        raise _file_error(f'Plik może mieć maksymalnie {_megabytes(MAX_BYTES[ext])}')

    root = Path(settings.MEDIA_ROOT)
    root.mkdir(parents=True, exist_ok=True)
    name = f'{uuid.uuid4().hex}.{ext}'
    file.seek(0)
    with open(root / name, 'xb') as out:
        for chunk in file.chunks():
            out.write(chunk)
    return f'{settings.MEDIA_URL}{name}'


def stored_path(name: str) -> Path | None:
    """Path of a stored upload, or None if the name is not one we generate or the file is gone."""
    if not STORED_NAME_RE.fullmatch(name):
        return None
    path = Path(settings.MEDIA_ROOT) / name
    return path if path.is_file() else None
