"""Reports — docs/API.md "Reports" (mock: handlers.ts 804–850). CSV/PDF export happens in the browser."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .. import schemas
from ..errors import ApiError, not_found, validation_error
from ..reports import child_report, class_report, fundraiser_report
from ..validation import parse, parse_iso_date

BUILDERS = {'fundraiser': fundraiser_report, 'child': child_report, 'class': class_report}


def _dates(request) -> dict:
    """from/to query (reportQuerySchema); like the mock, the error carries only the first message."""
    query = {key: request.query_params[key] for key in ('from', 'to') if key in request.query_params}
    try:
        return parse(schemas.report_query_schema, query, schemas.report_dates_in_order)
    except ApiError as exc:
        raise validation_error(next(iter(exc.field_errors.values()), exc.message)) from exc


@api_view(['GET'])
def report(request, report_type, object_id):
    dates = _dates(request)
    builder = BUILDERS.get(report_type)
    if builder is None:
        raise not_found('Nieznany typ raportu')
    date_from, date_to = (parse_iso_date(dates[key]) if dates[key] else None for key in ('from', 'to'))
    return Response(builder(object_id, request.user, date_from, date_to))
