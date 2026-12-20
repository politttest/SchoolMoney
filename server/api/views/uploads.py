"""Uploads — docs/API.md "Uploads" (mock: handlers.ts 734).

POST /api/uploads   (logged in)  multipart, field "file" -> 201 { url: "/uploads/<name>" }
GET  /uploads/<name> (public)    the stored file; <img src> and links cannot send the JWT,
                                 the random 128-bit name is what keeps files unguessable.
"""
from django.http import FileResponse, JsonResponse
from django.views.decorators.http import require_safe
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..errors import error_body
from ..uploads import CONTENT_TYPES, save_upload, stored_path


@api_view(['POST'])
def upload(request):
    return Response({'url': save_upload(request.FILES.get('file'))}, status=201)


@require_safe
def serve_upload(request, name: str):
    path = stored_path(name)
    if path is None:
        return JsonResponse(error_body('NOT_FOUND', 'Nie znaleziono'), status=404)
    response = FileResponse(open(path, 'rb'), content_type=CONTENT_TYPES[path.suffix[1:]])
    # An SVG opened directly must not run scripts on our origin; browsers must not guess the type.
    response['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    response['X-Content-Type-Options'] = 'nosniff'
    # Names are random and files are never overwritten, so they can be cached forever.
    response['Cache-Control'] = 'public, max-age=31536000, immutable'
    return response
