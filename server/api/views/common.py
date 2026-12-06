"""Endpoints and handlers that are not tied to a feature: health check, 404 and 500 in the API format."""
from datetime import datetime, timezone

from django.db import connection
from django.http import JsonResponse
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..errors import INTERNAL_ERROR_MESSAGE, error_body
from ..utils import iso_timestamp


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    """Backend is up and connected to the database."""
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
        return Response({'status': 'ok', 'database': 'connected', 'time': iso_timestamp(datetime.now(timezone.utc))})
    except Exception as exc:  # noqa: BLE001 - report any DB problem
        return Response({'status': 'error', 'database': 'disconnected', 'message': str(exc)}, status=500)


def not_found(request, exception=None):
    return JsonResponse(error_body('NOT_FOUND', 'Nie znaleziono'), status=404)


def server_error(request):
    return JsonResponse(error_body('INTERNAL_ERROR', INTERNAL_ERROR_MESSAGE), status=500)
