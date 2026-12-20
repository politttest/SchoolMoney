"""Uploads (issue #7; docs/API.md "Uploads")."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from api.schemas import LIMITS

pytestmark = pytest.mark.django_db

PNG = b'\x89PNG\r\n\x1a\n' + b'\x00' * 64
JPG = b'\xff\xd8\xff\xe0' + b'\x00' * 64
PDF = b'%PDF-1.7\n' + b'\x00' * 64
SVG = b'<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'


@pytest.fixture(autouse=True)
def media_root(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path / 'uploads'
    return settings.MEDIA_ROOT


@pytest.fixture
def api(make_user, auth_client):
    return auth_client(make_user())


def post_file(api, content: bytes, name: str = 'logo.png', content_type: str = 'image/png'):
    return api.post('/api/uploads', {'file': SimpleUploadedFile(name, content, content_type=content_type)},
                    format='multipart')


def file_error(r) -> str:
    assert r.status_code == 400, r.content
    error = r.json()['error']
    assert error['code'] == 'VALIDATION_ERROR'
    return error['fieldErrors']['file']


class TestUpload:
    def test_png_is_stored_and_served(self, api, client, media_root):
        r = post_file(api, PNG)
        assert r.status_code == 201, r.content
        url = r.json()['url']
        assert url.startswith('/uploads/') and url.endswith('.png')
        assert list(media_root.iterdir()) == [media_root / url.removeprefix('/uploads/')]

        got = client.get(url)  # public: <img src> cannot send the JWT
        assert got.status_code == 200
        assert b''.join(got.streaming_content) == PNG
        assert got['Content-Type'] == 'image/png'
        assert got['X-Content-Type-Options'] == 'nosniff'
        assert 'sandbox' in got['Content-Security-Policy']

    @pytest.mark.parametrize(('content', 'ext', 'mime'), [
        (JPG, 'jpg', 'image/jpeg'), (PDF, 'pdf', 'application/pdf'), (SVG, 'svg', 'image/svg+xml'),
    ])
    def test_other_allowed_types(self, api, client, content, ext, mime):
        r = post_file(api, content, name='plik.bin', content_type='application/octet-stream')
        assert r.status_code == 201, r.content
        assert r.json()['url'].endswith(f'.{ext}')
        assert client.get(r.json()['url'])['Content-Type'] == mime

    def test_type_comes_from_content_not_name(self, api):
        r = post_file(api, b'MZ\x90\x00 not an image', name='logo.png', content_type='image/png')
        assert file_error(r) == 'Dozwolone formaty: PNG, JPG, SVG, PDF'

    def test_client_file_name_is_ignored(self, api, media_root):
        r = post_file(api, PNG, name='../../config/settings.py')
        assert r.status_code == 201
        assert 'settings' not in r.json()['url']
        assert len(list(media_root.iterdir())) == 1

    def test_missing_file(self, api):
        r = api.post('/api/uploads', {}, format='multipart')
        assert r.status_code == 400
        assert r.json()['error'] == {'code': 'VALIDATION_ERROR', 'message': 'Brak pliku',
                                     'fieldErrors': {'file': 'Dołącz plik'}}

    def test_empty_file(self, api):
        assert file_error(post_file(api, b'')) == 'Plik jest pusty'

    def test_invoice_size_limit(self, api):
        limit = LIMITS['INVOICE_MAX_BYTES']
        assert post_file(api, PDF + b'\x00' * (limit - len(PDF))).status_code == 201
        too_big = PDF + b'\x00' * (limit - len(PDF) + 1)
        assert file_error(post_file(api, too_big, name='fv.pdf')) == 'Plik może mieć maksymalnie 5 MB'

    def test_svg_size_limit(self, api):
        too_big = SVG + b' ' * LIMITS['LOGO_MAX_BYTES']
        assert file_error(post_file(api, too_big, name='logo.svg')) == 'Plik może mieć maksymalnie 2 MB'

    def test_requires_login(self, client):
        r = client.post('/api/uploads', {'file': SimpleUploadedFile('a.png', PNG)}, format='multipart')
        assert r.status_code == 401


class TestServe:
    @pytest.mark.parametrize('name', ['missing0000000000000000000000000.png', '0' * 32 + '.png', 'settings.py',
                                      '..%2Fconfig%2Fsettings.py', '0' * 32 + '.exe'])
    def test_unknown_or_invalid_name(self, client, name):
        r = client.get(f'/uploads/{name}')
        assert r.status_code == 404
        assert r.json()['error']['code'] == 'NOT_FOUND'

    def test_post_not_allowed(self, api, client):
        url = post_file(api, PNG).json()['url']
        assert client.post(url).status_code == 405
