"""Chat (issue #11; docs/API.md "Chat"). The seed output was also compared 1:1 with the mock."""
from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from api.auth import create_token
from api.models import Conversation, ConversationMember, Message, SchoolClass, User

from .test_fundraisers import world  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db


def start(api, other: User):
    return api.post('/api/conversations', {'userId': str(other.id)}, format='json')


def send(api, conv_id: str, content: str):
    return api.post(f'/api/conversations/{conv_id}/messages', {'content': content}, format='json')


def summary(api, conv_id: str) -> dict:
    return next(c for c in api.get('/api/conversations').json() if c['id'] == conv_id)


class TestStart:
    def test_direct_is_reused(self, world):
        r = start(world['as_ewa'], world['jan'])
        assert r.status_code == 201, r.json()
        body = r.json()
        assert body['type'] == 'DIRECT'
        assert (body['title'], body['subtitle'], body['lastMessage'], body['unreadCount']) == (
            'Jan Tomczak', 'Rodzic', None, 0)
        # again, and from the other side: the same conversation
        assert start(world['as_ewa'], world['jan']).json()['id'] == body['id']
        assert start(world['as_jan'], world['ewa']).json()['id'] == body['id']
        assert Conversation.objects.count() == 1

    def test_admin_treasurer(self, world):
        body = start(world['as_admin'], world['marta']).json()
        assert (body['type'], body['title'], body['subtitle']) == ('ADMIN_TREASURER', 'Marta Nowak', 'Skarbnik · 3B')
        for_marta = summary(world['as_marta'], body['id'])
        assert (for_marta['title'], for_marta['subtitle']) == ('Administrator', 'Kontakt z administratorem')
        assert Conversation.objects.get(id=body['id']).school_class == world['cls']

    def test_unknown_or_self(self, world):
        for user_id in (str(world['ewa'].id), '00000000-0000-0000-0000-000000000000', 'abc'):
            r = world['as_ewa'].post('/api/conversations', {'userId': user_id}, format='json')
            assert r.status_code == 404
            assert r.json()['error']['message'] == 'Nie znaleziono użytkownika'

    def test_validation(self, world):
        r = world['as_ewa'].post('/api/conversations', {}, format='json')
        assert r.status_code == 400 and 'userId' in r.json()['error']['fieldErrors']


class TestMessages:
    def test_send_list_unread_and_read(self, world):
        conv = start(world['as_ewa'], world['jan']).json()['id']
        assert send(world['as_ewa'], conv, '  Cześć!  ').status_code == 201
        r = send(world['as_ewa'], conv, 'Jak tam?')
        assert r.json()['content'] == 'Jak tam?' and r.json()['isMine'] is True

        msgs = world['as_jan'].get(f'/api/conversations/{conv}/messages').json()
        assert [(m['content'], m['isMine'], m['sender']['firstName']) for m in msgs] == [
            ('Cześć!', False, 'Ewa'), ('Jak tam?', False, 'Ewa')]

        for_jan = summary(world['as_jan'], conv)
        assert for_jan['unreadCount'] == 2
        assert for_jan['lastMessage']['content'] == 'Jak tam?' and for_jan['lastMessage']['senderName'] == 'Ewa'
        for_ewa = summary(world['as_ewa'], conv)
        assert for_ewa['unreadCount'] == 0 and for_ewa['lastMessage']['senderName'] == 'Ty'

        assert world['as_jan'].post(f'/api/conversations/{conv}/read').status_code == 204
        assert summary(world['as_jan'], conv)['unreadCount'] == 0
        send(world['as_ewa'], conv, 'Halo?')
        assert summary(world['as_jan'], conv)['unreadCount'] == 1

    def test_empty_message(self, world):
        conv = start(world['as_ewa'], world['jan']).json()['id']
        r = send(world['as_ewa'], conv, '   ')
        assert r.status_code == 400
        assert r.json()['error']['fieldErrors'] == {'content': 'Napisz wiadomość'}

    def test_non_member_gets_404(self, world):
        conv = start(world['as_ewa'], world['jan']).json()['id']
        for call in (lambda a: a.get(f'/api/conversations/{conv}/messages'), lambda a: send(a, conv, 'x'),
                     lambda a: a.post(f'/api/conversations/{conv}/read')):
            r = call(world['as_piotr'])
            assert r.status_code == 404
            assert r.json()['error']['message'] == 'Nie znaleziono rozmowy'
        assert world['as_piotr'].get('/api/conversations/not-a-uuid/messages').status_code == 404

    def test_latest_message_first(self, world):
        a = start(world['as_ewa'], world['jan']).json()['id']
        b = start(world['as_ewa'], world['marta']).json()['id']
        send(world['as_ewa'], a, 'pierwsza')
        send(world['as_ewa'], b, 'druga')
        assert [c['id'] for c in world['as_ewa'].get('/api/conversations').json()] == [b, a]


class TestMessageOrder:
    def test_same_clock_tick_keeps_send_order(self, world, monkeypatch):
        """Messages sent within one clock tick (common on Windows) still come back in send order."""
        from django.utils import timezone as tz
        frozen = tz.now()
        monkeypatch.setattr('django.utils.timezone.now', lambda: frozen)
        monkeypatch.setattr(Message._meta.get_field('created_at'), 'default', lambda: frozen)
        conv = start(world['as_ewa'], world['jan']).json()['id']
        for text in ['jeden', 'dwa', 'trzy', 'cztery', 'pięć']:
            assert send(world['as_ewa'], conv, text).status_code == 201
        msgs = world['as_jan'].get(f'/api/conversations/{conv}/messages').json()
        assert [m['content'] for m in msgs] == ['jeden', 'dwa', 'trzy', 'cztery', 'pięć']
        assert summary(world['as_jan'], conv)['lastMessage']['content'] == 'pięć'
        assert summary(world['as_jan'], conv)['unreadCount'] == 5
        assert summary(world['as_ewa'], conv)['unreadCount'] == 0


class TestClassGroup:
    def test_class_group_after_approval(self, world):
        cls = world['as_marta'].post('/api/classes', {'name': '4A', 'schoolName': 'SP 12', 'schoolYear': '2026/27'},
                                     format='json')
        assert cls.status_code == 201, cls.json()
        group = next(c for c in world['as_marta'].get('/api/conversations').json() if c['type'] == 'CLASS_GROUP')
        assert (group['title'], group['subtitle']) == ('Klasa 4A', 'Skarbnik i 0 rodziców')


class TestContacts:
    def test_parent_sees_class_members(self, world):
        contacts = world['as_ewa'].get('/api/conversations/contacts').json()
        assert [(c['firstName'], c['subtitle']) for c in contacts] == [
            ('Marta', 'Skarbnik · Klasa 3B'), ('Jan', 'Rodzic · Klasa 3B')]

    def test_admin_sees_treasurers(self, world):
        assert [c['lastName'] for c in world['as_admin'].get('/api/conversations/contacts').json()] == ['Nowak']

    def test_outsider_has_none(self, world):
        assert world['as_piotr'].get('/api/conversations/contacts').json() == []


class TestSeed:
    @pytest.fixture
    def seeded(self, db):
        call_command('seed')

    def as_(self, client, email):
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {create_token(User.objects.get(email=email))}')
        return client

    def test_3b_group_visible_to_3b_parents(self, seeded, client):
        cls = SchoolClass.objects.get(name='3B')
        group = Conversation.objects.get(type='CLASS_GROUP', school_class=cls)
        ewa = self.as_(client, 'ewa.k@example.com')
        row = next(c for c in ewa.get('/api/conversations').json() if c['id'] == str(group.id))
        assert row['title'] == 'Klasa 3B'
        assert row['subtitle'] == f'Skarbnik i {group.members.count() - 1} rodziców'

    def test_list_has_no_n_plus_1(self, seeded, client, django_assert_max_num_queries):
        marta = self.as_(client, 'marta.nowak@example.com')
        with django_assert_max_num_queries(10):
            few = marta.get('/api/conversations').json()
        user = User.objects.get(email='marta.nowak@example.com')
        for other in User.objects.exclude(id=user.id).filter(role='PARENT')[:15]:  # many more conversations
            conv = Conversation.objects.create(type='DIRECT')
            ConversationMember.objects.bulk_create([ConversationMember(conversation=conv, user=user),
                                                    ConversationMember(conversation=conv, user=other)])
            Message.objects.create(conversation=conv, sender=other, content='hej',
                                   created_at=timezone.now() - timedelta(minutes=1))
        with django_assert_max_num_queries(10):
            many = marta.get('/api/conversations').json()
        assert len(many) >= len(few) + 15
