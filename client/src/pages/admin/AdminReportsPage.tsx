import { Download } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { endpoints } from '../../api/endpoints';
import { qk } from '../../api/hooks';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/Card';
import { ErrorState, Spinner } from '../../components/ui/feedback';
import { ReportView } from '../../features/reports/ReportView';
import { downloadText, reportToCsv } from '../../lib/csv';

export function AdminReportsPage() {
  const report = useQuery({ queryKey: [...qk.admin, 'report'], queryFn: endpoints.adminReport });
  return (
    <>
      <PageHeader
        title="Raport systemowy"
        subtitle="Wszystkie operacje na zbiórkach w systemie"
        actions={
          <>
            <Button
              variant="outline"
              icon={<Download className="size-4" />}
              disabled={!report.data}
              onClick={() => report.data && downloadText('raport-systemowy.csv', reportToCsv(report.data))}
            >
              CSV
            </Button>
            <Button icon={<Download className="size-4" />} disabled={!report.data} onClick={() => window.print()}>
              Pobierz PDF
            </Button>
          </>
        }
      />
      {report.isLoading ? <Spinner /> : report.isError ? <ErrorState onRetry={report.refetch} /> : <ReportView report={report.data!} />}
    </>
  );
}
