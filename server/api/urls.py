"""All routes under /api — the contract is docs/API.md (frontend: client/src/api/endpoints.ts)."""
from django.urls import path

from .views import auth, common

urlpatterns = [
    path('health', common.health),
    # Auth & profile
    path('auth/login', auth.login),
    path('auth/register', auth.register),
    path('auth/me', auth.me),
    path('me', auth.update_profile),
    path('me/bank-account', auth.set_bank_account),
]
