from django.urls import include, path, re_path

from api.views.common import not_found

urlpatterns = [
    path('api/', include('api.urls')),
    # Any other /api/* path -> 404 in the API error format (instead of Django's HTML page).
    re_path(r'^api/', not_found),
]

handler404 = 'api.views.common.not_found'
handler500 = 'api.views.common.server_error'
