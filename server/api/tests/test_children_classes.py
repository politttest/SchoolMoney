"""Children & classes (docs/API.md, BACKEND_TASKS.md §4: add child, join with code, treasurer approves, child in class)."""
import re
from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from api.ledger import transfer
from api.models import (
    Account,
    AccountType,
    Child,
    ClassEnrollment,
    ClassInviteCode,
    Conversation,
    ConversationMember,
    Fundraiser,
    SchoolClass,
    User,
)

pytestmark = pytest.mark.django_db

CHILD = {'firstName': 'Zosia', 'lastName': 'Nowak', 'birthDate': '2018-03-14'}


@pytest.fixture
def world(make_user, auth_client):
    """Treasurer Marta with class 3B (code 3B-K7QX + group chat) and parent Ewa with no children yet."""
    marta = make_user('marta@example.com', first='Marta', last='Nowak')
    ewa = make_user('ewa@example.com', first='Ewa', last='Kaczmarek')
    cls = SchoolClass.objects.create(name='3B', school_name='SP 12', school_year='2026/27', treasurer=marta)
    ClassInviteCode.objects.create(school_class=cls, code='3B-K7QX')
    conv = Conversation.objects.create(type='CLASS_GROUP', school_class=cls)
    ConversationMember.objects.create(conversation=conv, user=marta)
    return {'marta': marta, 'ewa': ewa, 'cls': cls, 'conv': conv,
            'as_marta': auth_client(marta), 'as_ewa': auth_client(ewa)}


def add_child(api, data=CHILD) -> dict:
    r = api.post('/api/children', data, format='json')
    assert r.status_code == 201, r.json()
    return r.json()


class TestChildren:
    def test_create_and_list(self, world):
        child = add_child(world['as_ewa'])
        assert child == {
            'id': child['id'], 'firstName': 'Zosia', 'lastName': 'Nowak', 'birthDate': '2018-03-14', 'avatarUrl': None,
            'class': None, 'enrollmentStatus': None, 'activeFundraisers': 0, 'amountDue': 0,
        }
        assert [c['id'] for c in world['as_ewa'].get('/api/children').json()] == [child['id']]
        assert world['as_marta'].get('/api/children').json() == []  # only own children

    def test_validation(self, world):
        r = world['as_ewa'].post('/api/children', {**CHILD, 'birthDate': '2999-01-01'}, format='json')
        assert r.status_code == 400
        assert 'przyszłości' in r.json()['error']['fieldErrors']['birthDate']

    def test_update(self, world):
        child = add_child(world['as_ewa'])
        r = world['as_ewa'].patch(f"/api/children/{child['id']}", {**CHILD, 'firstName': 'Zofia'}, format='json')
        assert r.status_code == 200 and r.json()['firstName'] == 'Zofia'

    def test_avatar_saved_changed_and_removed(self, world):
        child = add_child(world['as_ewa'], {**CHILD, 'avatarUrl': '/uploads/' + 'a' * 32 + '.png'})
        assert child['avatarUrl'] == '/uploads/' + 'a' * 32 + '.png'
        url = f"/api/children/{child['id']}"
        r = world['as_ewa'].patch(url, {**CHILD, 'avatarUrl': '/uploads/' + 'b' * 32 + '.jpg'}, format='json')
        assert r.json()['avatarUrl'] == '/uploads/' + 'b' * 32 + '.jpg'
        assert world['as_ewa'].get('/api/children').json()[0]['avatarUrl'].endswith('.jpg')
        # full edit: an empty or missing photo removes it
        assert world['as_ewa'].patch(url, {**CHILD, 'avatarUrl': ''}, format='json').json()['avatarUrl'] is None
        world['as_ewa'].patch(url, {**CHILD, 'avatarUrl': '/uploads/' + 'c' * 32 + '.png'}, format='json')
        assert world['as_ewa'].patch(url, CHILD, format='json').json()['avatarUrl'] is None

    def test_avatar_in_class_children_table(self, world):
        child = add_child(world['as_ewa'], {**CHILD, 'avatarUrl': '/uploads/' + 'a' * 32 + '.png'})
        ClassEnrollment.objects.create(child_id=child['id'], school_class=world['cls'], status='ACTIVE')
        rows = world['as_marta'].get(f"/api/classes/{world['cls'].id}/children").json()
        assert rows[0]['avatarUrl'] == '/uploads/' + 'a' * 32 + '.png'

    def test_someone_elses_child_is_404(self, world):
        child = add_child(world['as_ewa'])
        for method, url in [('patch', f"/api/children/{child['id']}"), ('delete', f"/api/children/{child['id']}"),
                            ('post', f"/api/children/{child['id']}/leave-class"), ('delete', '/api/children/not-a-uuid')]:
            r = getattr(world['as_marta'], method)(url, CHILD, format='json')
            assert r.status_code == 404, (method, url)
            assert r.json()['error']['code'] == 'NOT_FOUND'

    def test_delete(self, world):
        child = add_child(world['as_ewa'])
        assert world['as_ewa'].delete(f"/api/children/{child['id']}").status_code == 204
        assert not Child.objects.exists()

    def test_cannot_delete_child_with_transactions(self, world, external):
        child = add_child(world['as_ewa'])
        ewa = world['ewa']
        fund_acc = Account.objects.create(type=AccountType.FUNDRAISER, number='SM00TEST')
        f = Fundraiser.objects.create(school_class=world['cls'], author=world['marta'], account=fund_acc, title='Teatr',
                                      amount_per_child=4500, start_date='2026-11-01', end_date='2026-12-01')
        transfer(type='TOP_UP', from_account=external, to_account=ewa.account, amount=1000, initiated_by=ewa)
        transfer(type='CONTRIBUTION', from_account=ewa.account, to_account=fund_acc, amount=1000, initiated_by=ewa,
                 fundraiser=f, child=Child.objects.get(id=child['id']))
        r = world['as_ewa'].delete(f"/api/children/{child['id']}")
        assert r.status_code == 409
        assert r.json()['error']['code'] == 'CONFLICT'


class TestEnrolmentFlow:
    def test_join_approve_appears_in_class(self, world):
        """Figma 06/07: add child, join with code, treasurer approves, child appears in the class table."""
        child = add_child(world['as_ewa'])
        r = world['as_ewa'].post(f"/api/children/{child['id']}/join-class", {'code': ' 3b-k7qx '}, format='json')
        assert r.status_code == 200
        assert r.json()['enrollmentStatus'] == 'PENDING'
        assert r.json()['class'] == {'id': str(world['cls'].id), 'name': '3B', 'schoolName': 'SP 12', 'isTreasurer': False}
        # parent cannot see the class until approved
        assert world['as_ewa'].get('/api/classes').json() == []

        pending = world['as_marta'].get(f"/api/classes/{world['cls'].id}/pending").json()
        assert len(pending) == 1
        assert pending[0]['child']['firstName'] == 'Zosia'
        assert pending[0]['parent']['firstName'] == 'Ewa'

        url = f"/api/classes/{world['cls'].id}/enrollments/{pending[0]['enrollmentId']}/approve"
        assert world['as_marta'].post(url).status_code == 204
        assert world['as_marta'].post(url).status_code == 404  # no longer pending

        rows = world['as_marta'].get(f"/api/classes/{world['cls'].id}/children").json()
        assert [r['firstName'] for r in rows] == ['Zosia']
        assert rows[0]['parent']['lastName'] == 'Kaczmarek'
        assert world['as_ewa'].get('/api/children').json()[0]['enrollmentStatus'] == 'ACTIVE'
        assert [c['name'] for c in world['as_ewa'].get('/api/classes').json()] == ['3B']
        # parent joined the class group chat
        assert ConversationMember.objects.filter(conversation=world['conv'], user=world['ewa']).exists()

    def test_reject(self, world):
        child = add_child(world['as_ewa'])
        world['as_ewa'].post(f"/api/children/{child['id']}/join-class", {'code': '3B-K7QX'}, format='json')
        enrollment = ClassEnrollment.objects.get()
        url = f"/api/classes/{world['cls'].id}/enrollments/{enrollment.id}/reject"
        assert world['as_marta'].post(url).status_code == 204
        enrollment.refresh_from_db()
        assert enrollment.status == 'REMOVED'
        assert world['as_ewa'].get('/api/children').json()[0]['class'] is None

    def test_unknown_action_is_404(self, world):
        child = add_child(world['as_ewa'])
        world['as_ewa'].post(f"/api/children/{child['id']}/join-class", {'code': '3B-K7QX'}, format='json')
        url = f"/api/classes/{world['cls'].id}/enrollments/{ClassEnrollment.objects.get().id}/delete"
        assert world['as_marta'].post(url).status_code == 404
        assert ClassEnrollment.objects.get().status == 'PENDING'

    def test_treasurers_own_child_is_active_immediately(self, world):
        child = add_child(world['as_marta'])
        r = world['as_marta'].post(f"/api/children/{child['id']}/join-class", {'code': '3B-K7QX'}, format='json')
        assert r.json()['enrollmentStatus'] == 'ACTIVE'
        assert r.json()['class']['isTreasurer'] is True

    @pytest.mark.parametrize('code', ['9Z-AAAA', '3B-OLD1'])
    def test_invalid_or_expired_code(self, world, code):
        ClassInviteCode.objects.create(school_class=world['cls'], code='3B-OLD1',
                                       expires_at=timezone.now() - timedelta(days=1))
        child = add_child(world['as_ewa'])
        r = world['as_ewa'].post(f"/api/children/{child['id']}/join-class", {'code': code}, format='json')
        assert r.status_code == 422
        assert r.json()['error'] == {'code': 'INVALID_CLASS_CODE', 'message': 'Kod jest nieprawidłowy lub wygasł',
                                     'fieldErrors': {'code': 'Kod jest nieprawidłowy lub wygasł'}}

    def test_cannot_join_twice(self, world):
        child = add_child(world['as_ewa'])
        url = f"/api/children/{child['id']}/join-class"
        world['as_ewa'].post(url, {'code': '3B-K7QX'}, format='json')
        r = world['as_ewa'].post(url, {'code': '3B-K7QX'}, format='json')
        assert r.status_code == 409

    def test_leave_class(self, world):
        child = add_child(world['as_ewa'])
        url = f"/api/children/{child['id']}"
        assert world['as_ewa'].post(f'{url}/leave-class').status_code == 409  # not in a class
        world['as_ewa'].post(f'{url}/join-class', {'code': '3B-K7QX'}, format='json')
        r = world['as_ewa'].post(f'{url}/leave-class')
        assert r.status_code == 200 and r.json()['class'] is None
        # can join again after leaving
        assert world['as_ewa'].post(f'{url}/join-class', {'code': '3B-K7QX'}, format='json').status_code == 200


class TestClasses:
    def test_create_class(self, world):
        r = world['as_ewa'].post('/api/classes', {'name': '1a', 'schoolName': 'SP 5', 'schoolYear': '2026/27'}, format='json')
        assert r.status_code == 201
        body = r.json()
        assert body['name'] == '1A' and body['isTreasurer'] is True and body['childrenCount'] == 0
        assert body['treasurer']['firstName'] == 'Ewa'
        assert body['inviteCode']['code'].startswith('1A-') and len(body['inviteCode']['code']) == 7
        assert body['inviteCode']['expiresAt'] is None
        assert str(SchoolClass.objects.get(name='1A').id) in world['as_ewa'].get('/api/auth/me').json()['treasurerOfClassIds']
        assert ConversationMember.objects.filter(conversation__school_class_id=body['id'], user=world['ewa']).exists()

    def test_invite_code_with_polish_class_name_matches_format(self, world):
        r = world['as_ewa'].post('/api/classes', {'name': 'Ł 2', 'schoolName': 'SP 5', 'schoolYear': '2026/27'}, format='json')
        assert re.match(r'^[A-Z0-9]{1,4}-[A-Z0-9]{4}$', r.json()['inviteCode']['code'])

    def test_detail_shows_invite_code_only_to_treasurer(self, world):
        child = add_child(world['as_ewa'])
        ClassEnrollment.objects.create(child_id=child['id'], school_class=world['cls'], status='ACTIVE')
        url = f"/api/classes/{world['cls'].id}"
        assert world['as_marta'].get(url).json()['inviteCode'] == {'code': '3B-K7QX', 'expiresAt': None}
        as_parent = world['as_ewa'].get(url).json()
        assert as_parent['inviteCode'] is None
        assert as_parent['childrenCount'] == 1

    def test_non_member_gets_404_and_non_treasurer_403(self, world):
        url = f"/api/classes/{world['cls'].id}"
        assert world['as_ewa'].get(url).status_code == 404
        assert world['as_ewa'].get(f'{url}/children').status_code == 404
        assert world['as_ewa'].get(f'{url}/pending').status_code == 403
        assert world['as_ewa'].post(f'{url}/invite-code').status_code == 403
        assert world['as_marta'].get('/api/classes/not-a-uuid').status_code == 404

    def test_regenerate_code_deactivates_old(self, world):
        r = world['as_marta'].post(f"/api/classes/{world['cls'].id}/invite-code")
        assert r.status_code == 200
        new_code = r.json()['code']
        assert new_code != '3B-K7QX' and new_code.startswith('3B-')
        assert ClassInviteCode.objects.filter(school_class=world['cls'], is_active=True).get().code == new_code
        child = add_child(world['as_ewa'])
        old = world['as_ewa'].post(f"/api/children/{child['id']}/join-class", {'code': '3B-K7QX'}, format='json')
        assert old.status_code == 422

    def test_treasurer_removes_child(self, world):
        child = add_child(world['as_ewa'])
        ClassEnrollment.objects.create(child_id=child['id'], school_class=world['cls'], status='ACTIVE')
        url = f"/api/classes/{world['cls'].id}/children/{child['id']}"
        assert world['as_ewa'].delete(url).status_code == 403
        assert world['as_marta'].delete(url).status_code == 204
        assert world['as_marta'].delete(url).status_code == 404
        assert world['as_marta'].get(f"/api/classes/{world['cls'].id}/children").json() == []


class TestWithSeedData:
    """Numbers the Figma screens show for the demo data."""

    @pytest.fixture
    def marta(self, db, auth_client):
        call_command('seed')
        return auth_client(User.objects.get(email='marta.nowak@example.com'))

    def test_martas_children(self, marta):
        kids = {c['firstName']: c for c in marta.get('/api/children').json()}
        assert kids['Zofia']['amountDue'] == 2500 and kids['Zofia']['activeFundraisers'] == 2
        assert kids['Zofia']['class']['name'] == '3B' and kids['Zofia']['class']['isTreasurer'] is True
        assert kids['Jakub']['amountDue'] == 3000 and kids['Jakub']['class']['isTreasurer'] is False

    def test_class_3b(self, marta):
        classes = marta.get('/api/classes').json()
        assert [c['name'] for c in classes] == ['3B', '1A']  # treasurer class first
        c3b = classes[0]['id']
        detail = marta.get(f'/api/classes/{c3b}').json()
        assert detail['childrenCount'] == 24
        assert detail['inviteCode'] == {'code': '3B-K7QX', 'expiresAt': '2026-12-31'}
        rows = marta.get(f'/api/classes/{c3b}/children').json()
        assert len(rows) == 24
        assert rows[0]['lastName'] == 'Adamczyk' and rows[-1]['lastName'] == 'Zając'
        assert [r['lastName'] for r in rows].index('Czarnecka') < [r['lastName'] for r in rows].index('Dąbrowska')
        zofia = next(r for r in rows if r['firstName'] == 'Zofia')
        assert (zofia['paidFundraisers'], zofia['activeFundraisers'], zofia['amountDue']) == (1, 2, 2500)
        pending = marta.get(f'/api/classes/{c3b}/pending').json()
        assert [p['child']['firstName'] for p in pending] == ['Lena', 'Igor']

