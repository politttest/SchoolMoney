"""End-to-end smoke test of the manual checklist (docs/BACKEND_TASKS.md §10, issue #14).

Runs every flow of the checklist through the real stack (nginx -> Django -> Postgres), as the frontend
does. It CHANGES data, so run it on a fresh seed, e.g. in a throw-away Docker project:

    docker compose -p schoolmoney-e2e up --build -d
    python server/scripts/smoke_e2e.py            # default http://localhost:8080
    docker compose -p schoolmoney-e2e down -v     # remove the throw-away database

Prints OK / FAIL per step and exits with 1 on any failure. Standard library only.
"""
import json
import sys
import urllib.error
import urllib.request
import uuid
from datetime import date, timedelta

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080').rstrip('/')
failures = []


def call(method, path, token=None, body=None, raw=None, content_type='application/json'):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    headers = {'Content-Type': content_type} if data is not None else {}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req) as r:
            payload = r.read()
            ctype = r.headers.get('Content-Type', '')
            return r.status, (json.loads(payload) if payload and 'json' in ctype else payload)
    except urllib.error.HTTPError as e:
        payload = e.read()
        try:
            return e.code, json.loads(payload)
        except ValueError:
            return e.code, payload


def check(name, condition, detail=''):
    print(('OK   ' if condition else 'FAIL ') + name + ('' if condition else f'  -> {detail}'))
    if not condition:
        failures.append(name)


def login(email, password='password123'):
    status, body = call('POST', '/api/auth/login', body={'email': email, 'password': password})
    return status, body


def multipart(filename, content, ctype):
    boundary = uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            f'Content-Type: {ctype}\r\n\r\n').encode() + content + f'\r\n--{boundary}--\r\n'.encode()
    return body, f'multipart/form-data; boundary={boundary}'


def upload(token, filename, content, ctype):
    raw, multipart_type = multipart(filename, content, ctype)
    return call('POST', '/api/uploads', token, raw=raw, content_type=multipart_type)


# ── login (parent / admin / blocked) ──
s, b = login('marta.nowak@example.com')
check('login parent', s == 200 and b['user']['treasurerOfClassIds'], (s, b))
marta = b['token']
s, b = login('admin@schoolmoney.pl')
check('login admin', s == 200 and b['user']['role'] == 'ADMIN', (s, b))
admin = b['token']
s, b = login('r.bielak@example.com')
check('login blocked -> 403 ACCOUNT_BLOCKED', s == 403 and b['error']['code'] == 'ACCOUNT_BLOCKED', (s, b))
s, b = login('marta.nowak@example.com', 'zle-haslo1')
check('login wrong password -> 401', s == 401, (s, b))
s, b = login('ewa.k@example.com')
ewa = b['token']

# ── dashboard numbers (Figma: 2 fundraisers due, 55,00 zł, wallet 15,00 zł) ──
s, dash = call('GET', '/api/dashboard', marta)
check('dashboard numbers', s == 200 and (dash['amountDue'], dash['dueFundraisers'], dash['walletBalance']) == (5500, 2, 1500),
      (s, {k: dash.get(k) for k in ('amountDue', 'dueFundraisers', 'walletBalance')}))

# ── class 3B, invite code, register with class code ──
s, classes = call('GET', '/api/classes', marta)
c3b = next(c for c in classes if c['name'] == '3B')
s, detail = call('GET', f"/api/classes/{c3b['id']}", marta)
code = detail['inviteCode']['code']
check('treasurer sees invite code', s == 200 and code, (s, detail.get('inviteCode')))
new_email = f'e2e.{uuid.uuid4().hex[:6]}@example.com'
s, b = call('POST', '/api/auth/register', body={'firstName': 'Olga', 'lastName': 'Testowa', 'email': new_email,
                                               'password': 'haslo1234', 'classCode': code.lower(), 'acceptTerms': True})
check('register with class code', s == 201 and b['token'], (s, b))
olga = b['token']
s, b = call('POST', '/api/auth/register', body={'firstName': 'Olga', 'lastName': 'Testowa', 'email': new_email,
                                               'password': 'haslo1234', 'acceptTerms': True})
check('register e-mail taken -> 409', s == 409 and 'email' in b['error'].get('fieldErrors', {}), (s, b))
s, b = call('POST', '/api/auth/register', body={'firstName': 'Ala', 'lastName': 'Zła', 'email': 'x' + new_email,
                                               'password': 'haslo1234', 'classCode': '3B-ZZZZ', 'acceptTerms': True})
check('register unknown class code -> 422', s == 422 and b['error']['code'] == 'INVALID_CLASS_CODE', (s, b))

# ── children: add, join class, approve / reject, remove ──
s, kid = call('POST', '/api/children', olga, {'firstName': 'Tosia', 'lastName': 'Testowa', 'birthDate': '2018-05-01'})
check('add child', s == 201, (s, kid))
s, kid2 = call('POST', '/api/children', olga, {'firstName': 'Bartek', 'lastName': 'Testowy', 'birthDate': '2017-03-02'})
s, b = call('POST', f"/api/children/{kid['id']}/join-class", olga, {'code': code})
check('join class -> PENDING', s == 200 and b['enrollmentStatus'] == 'PENDING', (s, b))
call('POST', f"/api/children/{kid2['id']}/join-class", olga, {'code': code})
s, pending = call('GET', f"/api/classes/{c3b['id']}/pending", marta)
p1 = next(p for p in pending if p['child']['firstName'] == 'Tosia')
p2 = next(p for p in pending if p['child']['firstName'] == 'Bartek')
s, _ = call('POST', f"/api/classes/{c3b['id']}/enrollments/{p1['enrollmentId']}/approve", marta)
check('approve child', s == 204, s)
s, _ = call('POST', f"/api/classes/{c3b['id']}/enrollments/{p2['enrollmentId']}/reject", marta)
check('reject child', s == 204, s)
s, kids = call('GET', '/api/children', olga)
statuses = {k['firstName']: k['enrollmentStatus'] for k in kids}
check('statuses after approve / reject', statuses == {'Tosia': 'ACTIVE', 'Bartek': None}, statuses)
s, convs = call('GET', '/api/conversations', olga)
check('approved parent is in the class group chat', any(c['title'] == 'Klasa 3B' for c in convs), convs)

# ── class code regenerate ──
s, b = call('POST', f"/api/classes/{c3b['id']}/invite-code", marta)
check('regenerate class code', s == 200 and b['code'] != code, (s, b))
s, b = call('POST', f"/api/children/{kid2['id']}/join-class", olga, {'code': code})
check('old code no longer works', s == 422, (s, b))

# ── fundraiser with logo, edit ──
png = b'\x89PNG\r\n\x1a\n' + b'\x00' * 100
s, up = upload(marta, 'logo.png', png, 'image/png')
check('upload logo', s == 201 and up['url'].startswith('/uploads/'), (s, up))
s, served = call('GET', up['url'])
check('logo served through nginx', s == 200 and served == png, s)
fundraiser = {'classId': c3b['id'], 'title': 'Test E2E', 'goal': 'Sprawdzenie', 'description': 'Opis',
              'logoUrl': up['url'], 'amountPerChild': 2000, 'startDate': date.today().isoformat(),
              'endDate': (date.today() + timedelta(days=40)).isoformat(),
              'allowPartialPayments': True}
s, f = call('POST', '/api/fundraisers', marta, fundraiser)
check('create fundraiser with logo', s == 201 and f['logoUrl'] == up['url'], (s, f))
s, past = call('POST', '/api/fundraisers', marta, {**fundraiser, 'startDate': '2020-01-01', 'endDate': '2020-01-02'})
check('fundraiser cannot start in the past', s == 400 and past['error']['fieldErrors'].get('startDate')
      == 'Data rozpoczęcia nie może być w przeszłości', (s, past))
fields = {k: v for k, v in fundraiser.items() if k != 'classId'}
s, b = call('PATCH', f"/api/fundraisers/{f['id']}", marta, {**fields, 'title': 'Test E2E (edytowana)'})
check('edit fundraiser', s == 200 and b['title'] == 'Test E2E (edytowana)', (s, b))
tosia = next(p for p in b['participants'] if p['firstName'] == 'Tosia')
others = [p for p in b['participants'] if p['firstName'] != 'Tosia']

# ── payments: full / partial / for another child, withdraw own payment ──
s, b = call('PUT', '/api/me/bank-account', olga, {'iban': 'PL61109010140000071219812874'})
check('add bank account', s == 200, (s, b))
s, b = call('POST', f"/api/fundraisers/{f['id']}/payments", olga, {'childId': tosia['childId'], 'amount': 800})
check('partial payment', s == 200, (s, b))
s, b = call('POST', f"/api/fundraisers/{f['id']}/payments", olga, {'childId': tosia['childId'], 'amount': 1200})
check('pay the rest (full)', s == 200, (s, b))
s, b = call('POST', f"/api/fundraisers/{f['id']}/payments", olga, {'childId': tosia['childId'], 'amount': 100})
check('paying more than due -> 409', s == 409, (s, b))
s, b = call('POST', f"/api/fundraisers/{f['id']}/payments", olga, {'childId': others[0]['childId'], 'amount': 2000})
check('pay for another child', s == 200, (s, b))
s, _ = call('POST', f"/api/fundraisers/{f['id']}/payments/{others[0]['childId']}/withdraw", olga)
check('withdraw own payment', s == 204, s)
s, wallet = call('GET', '/api/wallet', olga)
check('withdrawn payment back in wallet', s == 200 and wallet['balance'] == 2000, (s, wallet))

# ── treasurer withdraw / deposit / invoice upload ──
s, _ = call('POST', f"/api/fundraisers/{f['id']}/withdraw", marta, {'amount': 1000, 'title': 'Materiały plastyczne'})
check('treasurer withdraw', s == 204, s)
s, alerts = call('GET', '/api/admin/alerts', admin)
check('admin alert: withdrawal without invoice', any(a['targetId'] == f['id'] for a in alerts), alerts)
s, _ = call('POST', f"/api/fundraisers/{f['id']}/deposit", marta, {'amount': 300})
check('treasurer deposit', s == 204, s)
s, pdf = upload(marta, 'fv.pdf', b'%PDF-1.7\n' + b'0' * 200, 'application/pdf')
s, inv = call('POST', f"/api/fundraisers/{f['id']}/invoices", marta,
              {'title': 'FV 1/2026', 'amount': 700, 'issueDate': '2026-12-15', 'fileUrl': pdf['url']})
check('invoice upload', s == 201 and inv['fileUrl'] == pdf['url'], (s, inv))
s, alerts = call('GET', '/api/admin/alerts', admin)
check('invoice clears the alert', not any(a['targetId'] == f['id'] for a in alerts), alerts)

# ── reports (3 types, date filter) ──
s, rf = call('GET', f"/api/reports/fundraiser/{f['id']}", marta)
check('fundraiser report balance = account', s == 200 and rf['summary']['balance'] == call('GET', f"/api/fundraisers/{f['id']}", marta)[1]['balance'], rf.get('summary'))
s, rc = call('GET', f"/api/reports/child/{kid['id']}", olga)
check('child report', s == 200 and rc['summary']['paidIn'] == 2000, (s, rc.get('summary')))
s, rcl = call('GET', f"/api/reports/class/{c3b['id']}?from=2026-11-01&to=2026-11-30", marta)
check('class report with date filter', s == 200 and all(r['date'][:7] == '2026-11' for r in rcl['rows']), s)
s, b = call('GET', f"/api/reports/class/{c3b['id']}?from=2026-12-01&to=2026-11-01", marta)
check('report dates in wrong order -> 400', s == 400, (s, b))

# ── close with refunds ──
s, closed = call('POST', f"/api/fundraisers/{f['id']}/close", marta)
check('close with refunds', s == 200 and closed['status'] == 'CLOSED' and closed['balance'] == 0, (s, closed.get('status'), closed.get('balance')))
s, refunds = call('GET', f"/api/fundraisers/{f['id']}/transactions?kind=refunds", marta)
check('refund rows exist', s == 200 and len(refunds) >= 1, refunds)
s, b = call('POST', f"/api/fundraisers/{f['id']}/payments", olga, {'childId': tosia['childId'], 'amount': 100})
check('payment on closed fundraiser -> 422', s == 422, (s, b))

# ── remove child from class ──
s, _ = call('DELETE', f"/api/classes/{c3b['id']}/children/{kid['id']}", marta)
check('remove child from class', s == 204, s)
s, kids = call('GET', '/api/children', olga)
check('removed child has no class', next(k for k in kids if k['firstName'] == 'Tosia')['class'] is None, kids)

# ── wallet top-up / payout ──
s0, before_top_up = call('GET', '/api/wallet', olga)
s, b = call('POST', '/api/wallet/top-up', olga, {'amount': 5000})
check('wallet top-up', s == 200 and b['balance'] == before_top_up['balance'] + 5000, (s, b))
before = b['balance']
s, b = call('POST', '/api/wallet/payout', olga, {'iban': 'PL61109010140000071219812874', 'amount': 1000})
check('wallet payout', s == 200 and b['balance'] == before - 1000, (s, b))
s, b = call('POST', '/api/wallet/payout', olga, {'iban': 'PL61109010140000071219812874', 'amount': 10 ** 7})
check('payout above balance -> 422', s == 422, (s, b))

# ── chat: new conversation, send, unread badge, read ──
s, contacts = call('GET', '/api/conversations/contacts', ewa)
check('contacts', s == 200 and len(contacts) > 0, s)
s, me = call('GET', '/api/auth/me', ewa)
s, conv = call('POST', '/api/conversations', olga, {'userId': me['id']})
check('new conversation', s == 201 and conv['type'] == 'DIRECT', (s, conv))
s, msg = call('POST', f"/api/conversations/{conv['id']}/messages", olga, {'content': 'Dzień dobry!'})
check('send message', s == 201 and msg['isMine'], (s, msg))
s, convs = call('GET', '/api/conversations', ewa)
row = next(c for c in convs if c['id'] == conv['id'])
check('unread badge for the receiver', row['unreadCount'] == 1, row)
call('POST', f"/api/conversations/{conv['id']}/read", ewa)
s, convs = call('GET', '/api/conversations', ewa)
check('read clears the badge', next(c for c in convs if c['id'] == conv['id'])['unreadCount'] == 0, convs)

# ── admin: block / unblock user & fundraiser, report, contact with treasurer ──
s, me_olga = call('GET', '/api/auth/me', olga)
s, _ = call('POST', f"/api/admin/users/{me_olga['id']}/block", admin, {'reason': 'Test E2E'})
check('admin block user', s == 204, s)
s, b = call('GET', '/api/auth/me', olga)
check('blocked user token rejected', s == 403 and b['error']['code'] == 'ACCOUNT_BLOCKED', (s, b))
s, _ = call('POST', f"/api/admin/users/{me_olga['id']}/unblock", admin)
check('admin unblock user', s == 204 and call('GET', '/api/auth/me', olga)[0] == 200, s)
s, fundraisers = call('GET', '/api/admin/fundraisers?q=Sandomierza', admin)
trip = fundraisers[0]
s, _ = call('POST', f"/api/admin/fundraisers/{trip['id']}/block", admin, {})
check('admin block fundraiser', s == 204, s)
s, b = call('POST', f"/api/fundraisers/{trip['id']}/payments", ewa, {'childId': str(uuid.uuid4()), 'amount': 100})
check('money operation on blocked fundraiser -> 422', s == 422 and b['error']['code'] == 'FUNDRAISER_CLOSED', (s, b))
s, _ = call('POST', f"/api/admin/fundraisers/{trip['id']}/unblock", admin)
check('admin unblock fundraiser', s == 204, s)
s, rep = call('GET', '/api/admin/report', admin)
check('admin system report', s == 200 and rep['title'] == 'Raport systemowy' and rep['rows'], s)
s, stats = call('GET', '/api/admin/stats', admin)
check('admin stats', s == 200 and stats['activeFundraisers'] >= 3, (s, stats))
s, treasurers = call('GET', '/api/admin/users?treasurers=true', admin)
marta_row = next(u for u in treasurers if u['email'] == 'marta.nowak@example.com')
s, conv = call('POST', '/api/conversations', admin, {'userId': marta_row['id']})
check('admin contacts treasurer (reuses seeded conversation)', s == 201 and conv['type'] == 'ADMIN_TREASURER', (s, conv))
s, msg = call('POST', f"/api/conversations/{conv['id']}/messages", admin, {'content': 'Proszę o fakturę.'})
s, convs = call('GET', '/api/conversations', marta)
row = next(c for c in convs if c['id'] == conv['id'])
check('treasurer sees admin message', row['title'] == 'Administrator' and row['unreadCount'] >= 1, row)
s, b = call('GET', '/api/admin/stats', marta)
check('parent on /admin -> 403', s == 403, (s, b))

print()
print(f'{len(failures)} failed' if failures else 'ALL OK')
sys.exit(1 if failures else 0)
