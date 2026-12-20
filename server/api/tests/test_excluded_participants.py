"""A child excluded from a fundraiser (fundraiser_children.is_excluded) is not a participant anywhere.

Payments, the participant list, the dashboard and reports already skip excluded children; the amount
due per child and the class children list must do the same (the mock: f.participantIds).
"""
import pytest

from api.models import FundraiserChild

from .test_fundraisers import create, world  # noqa: F401 - shared fixture

pytestmark = pytest.mark.django_db


@pytest.fixture
def zosia_excluded(world):
    """Two open fundraisers (45 zł and 10 zł); Zosia is excluded from the first one."""
    theatre = create(world)
    create(world, title='Mikołajki', amountPerChild=1000)
    FundraiserChild.objects.filter(fundraiser_id=theatre['id'], child=world['zosia']).update(is_excluded=True)
    return world


def test_children_list(zosia_excluded):
    w = zosia_excluded
    zosia = next(c for c in w['as_ewa'].get('/api/children').json() if c['id'] == str(w['zosia'].id))
    assert (zosia['activeFundraisers'], zosia['amountDue']) == (1, 1000)


def test_class_children(zosia_excluded):
    w = zosia_excluded
    rows = w['as_marta'].get(f"/api/classes/{w['cls'].id}/children").json()
    zosia = next(r for r in rows if r['childId'] == str(w['zosia'].id))
    kuba = next(r for r in rows if r['childId'] == str(w['kuba'].id))
    assert (zosia['activeFundraisers'], zosia['amountDue']) == (1, 1000)
    assert (kuba['activeFundraisers'], kuba['amountDue']) == (2, 5500)


def test_dashboard_and_child_report_agree(zosia_excluded):
    w = zosia_excluded
    assert w['as_ewa'].get('/api/dashboard').json()['amountDue'] == 1000
    report = w['as_ewa'].get(f"/api/reports/child/{w['zosia'].id}").json()
    assert report['summary']['missing'] == 1000
