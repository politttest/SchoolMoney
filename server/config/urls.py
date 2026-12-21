from django.urls import include, path, re_path

from api.views.common import not_found
from api.views.uploads import serve_upload

urlpatterns = [
    path('api/', include('api.urls')),
    # Any other /api/* path -> 404 in the API error format (instead of Django's HTML page).
    re_path(r'^api/', not_found),
    # Uploaded logos and invoices (nginx and Vite proxy /uploads to the API).
    path('uploads/<str:name>', serve_upload),
]

handler404 = 'api.views.common.not_found'
handler500 = 'api.views.common.server_error'
