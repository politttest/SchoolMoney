"""All routes under /api — the contract is docs/API.md (frontend: client/src/api/endpoints.ts)."""
from django.urls import path

from .views import admin, auth, chat, children, classes, common, dashboard, fundraiser_money, fundraisers, reports, uploads, wallet

urlpatterns = [
    path('health', common.health),
    # Auth & profile
    path('auth/login', auth.login),
    path('auth/register', auth.register),
    path('auth/me', auth.me),
    path('me', auth.update_profile),
    path('me/bank-account', auth.set_bank_account),
    # Dashboard & payments
    path('dashboard', dashboard.dashboard),
    path('payments/pay-all', dashboard.pay_all),
    # Children
    path('children', children.children),
    path('children/<str:child_id>', children.child_detail),
    path('children/<str:child_id>/join-class', children.join_class),
    path('children/<str:child_id>/leave-class', children.leave_class),
    # Classes
    path('classes', classes.classes),
    path('classes/<str:class_id>', classes.class_detail),
    path('classes/<str:class_id>/children', classes.class_children),
    path('classes/<str:class_id>/children/<str:child_id>', classes.remove_child_from_class),
    path('classes/<str:class_id>/pending', classes.pending_enrollments),
    path('classes/<str:class_id>/enrollments/<str:enrollment_id>/<str:action>', classes.decide_enrollment),
    path('classes/<str:class_id>/invite-code', classes.regenerate_invite_code),
    # Fundraisers
    path('fundraisers', fundraisers.fundraisers),
    path('fundraisers/<str:fundraiser_id>', fundraisers.fundraiser_detail),
    path('fundraisers/<str:fundraiser_id>/close', fundraisers.close_fundraiser),
    path('fundraisers/<str:fundraiser_id>/transactions', fundraisers.fundraiser_transactions),
    path('fundraisers/<str:fundraiser_id>/payments', fundraiser_money.pay),
    path('fundraisers/<str:fundraiser_id>/payments/<str:child_id>/withdraw', fundraiser_money.withdraw_payment),
    path('fundraisers/<str:fundraiser_id>/withdraw', fundraiser_money.treasurer_withdraw),
    path('fundraisers/<str:fundraiser_id>/deposit', fundraiser_money.treasurer_deposit),
    path('fundraisers/<str:fundraiser_id>/invoices', fundraiser_money.add_invoice),
    # Uploads (files are served at /uploads/<name>, see config/urls.py)
    path('uploads', uploads.upload),
    # Wallet
    path('wallet', wallet.wallet),
    path('wallet/transactions', wallet.wallet_transactions),
    path('wallet/top-up', wallet.top_up),
    path('wallet/payout', wallet.payout),
    # Chat (the frontend polls every 4 s)
    path('conversations', chat.conversations),
    path('conversations/contacts', chat.contacts),
    path('conversations/<str:conversation_id>/messages', chat.messages),
    path('conversations/<str:conversation_id>/read', chat.mark_read),
    # Reports
    path('reports/<str:report_type>/<str:object_id>', reports.report),
    # Admin
    path('admin/stats', admin.stats),
    path('admin/users', admin.users),
    path('admin/fundraisers', admin.fundraisers),
    path('admin/alerts', admin.alerts),
    path('admin/report', admin.report),
    path('admin/<str:target>/<str:target_id>/<str:action>', admin.block),
]
