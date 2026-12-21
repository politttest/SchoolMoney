"""Children — docs/API.md "Children" (mock: handlers.ts, section "children")."""
from datetime import date

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..errors import ApiError, conflict
from ..models import Child, ClassEnrollment, EnrollmentStatus, Transaction, User
from ..services import active_invite_code, current_enrollment, get_or_404, to_child_dto, to_child_dtos
from ..validation import parse_body

INVALID_CODE = 'Kod jest nieprawidłowy lub wygasł'


def own_child(child_id, user: User) -> Child:
    """Only the parent may manage a child; someone else's child is reported as missing."""
    return get_or_404(Child.objects.filter(parent=user), child_id, 'Nie znaleziono dziecka')


@api_view(['GET', 'POST'])
def children(request):
    user: User = request.user
    if request.method == 'GET':
        own = list(Child.objects.filter(parent=user).order_by('created_at'))
        return Response(to_child_dtos(own, user))

    data = parse_body(request, schemas.child_schema)
    child = Child.objects.create(
        parent=user,
        first_name=data['firstName'],
        last_name=data['lastName'],
        birth_date=date.fromisoformat(data['birthDate']),
        avatar_url=data.get('avatarUrl') or None,
    )
    return Response(to_child_dto(child, user), status=201)


@api_view(['PATCH', 'DELETE'])
def child_detail(request, child_id):
    user: User = request.user
    child = own_child(child_id, user)
    if request.method == 'PATCH':
        data = parse_body(request, schemas.child_schema)
        child.first_name = data['firstName']
        child.last_name = data['lastName']
        child.birth_date = date.fromisoformat(data['birthDate'])
        child.avatar_url = data.get('avatarUrl') or None  # full edit: no photo sent = photo removed
        child.save(update_fields=['first_name', 'last_name', 'birth_date', 'avatar_url'])
        return Response(to_child_dto(child, user))

    if Transaction.objects.filter(child=child).exists():
        raise conflict('Nie można usunąć dziecka z historią wpłat. Wypisz je z klasy.')
    child.delete()  # enrolments and fundraiser participation rows cascade
    return Response(status=204)


@api_view(['POST'])
def join_class(request, child_id):
    user: User = request.user
    child = own_child(child_id, user)
    data = parse_body(request, schemas.join_class_schema)
    invite = active_invite_code(data['code'])
    if invite is None:
        raise ApiError(422, 'INVALID_CLASS_CODE', INVALID_CODE, {'code': INVALID_CODE})
    with transaction.atomic():
        if current_enrollment(child):
            raise conflict('Dziecko jest już przypisane do klasy. Najpierw je wypisz.')
        # the treasurer's own child is approved immediately, others wait for confirmation
        immediate = invite.school_class.treasurer_id == user.id
        now = timezone.now()
        ClassEnrollment.objects.create(
            child=child,
            school_class=invite.school_class,
            invite_code=invite,
            status=EnrollmentStatus.ACTIVE if immediate else EnrollmentStatus.PENDING,
            requested_at=now,
            approved_at=now if immediate else None,
        )
    return Response(to_child_dto(child, user))


@api_view(['POST'])
def leave_class(request, child_id):
    """Leaves the current class (also withdraws a PENDING request). History stays as REMOVED."""
    user: User = request.user
    child = own_child(child_id, user)
    enrollment = current_enrollment(child)
    if enrollment is None:
        raise conflict('Dziecko nie jest przypisane do klasy')
    enrollment.status = EnrollmentStatus.REMOVED
    enrollment.left_at = timezone.now()
    enrollment.save(update_fields=['status', 'left_at'])
    return Response(to_child_dto(child, user))
