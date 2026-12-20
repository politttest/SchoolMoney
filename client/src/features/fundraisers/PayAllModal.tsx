import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Landmark, Wallet } from 'lucide-react';
import { ibanLast4 } from '@schoolmoney/shared';
import { errorMessage } from '../../api/client';
import { endpoints } from '../../api/endpoints';
import { useMoneyMutation } from '../../api/hooks';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../components/ui/Button';
import { KeyValueRow } from '../../components/ui/Card';
import { FormError } from '../../components/ui/form';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { formatPLN, plural } from '../../lib/format';

type Props = { open: boolean; onClose: () => void; amountDue: number; dueFundraisers: number; walletBalance: number };

/**
 * "Zapłać wszystko" confirmation: shows where the money comes from BEFORE paying
 * (wallet first, the rest is pulled from the user's bank account — same rule as a single payment).
 */
export function PayAllModal({ open, onClose, amountDue, dueFundraisers, walletBalance }: Props) {
  const { user } = useAuth();
  const toast = useToast();
  const payAll = useMoneyMutation(endpoints.payAll);
  const [error, setError] = useState<string | null>(null);

  const fromWallet = Math.min(walletBalance, amountDue);
  const fromBank = amountDue - fromWallet;
  const iban = user?.externalIban ?? null;
  const missingBank = fromBank > 0 && !iban;

  const onPay = async () => {
    setError(null);
    try {
      const r = await payAll.mutateAsync(undefined);
      const parts = [r.fromWallet > 0 && `${formatPLN(r.fromWallet)} z Portfela`, r.fromBank > 0 && `${formatPLN(r.fromBank)} z rachunku bankowego`].filter(
        Boolean,
      );
      toast.success(`Opłacono ${formatPLN(r.paidAmount)} (${parts.join(', ')})`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Zapłacić wszystko?"
      subtitle={`${dueFundraisers} ${plural(dueFundraisers, ['zbiórka', 'zbiórki', 'zbiórek'])} · pełne kwoty za Twoje dzieci`}
    >
      <div className="flex flex-col gap-4">
        <FormError message={error} />
        <div>
          <KeyValueRow
            label={
              <span className="inline-flex items-center gap-2">
                <Wallet className="size-4" /> Z Portfela
              </span>
            }
            value={formatPLN(fromWallet)}
          />
          <KeyValueRow
            label={
              <span className="inline-flex items-center gap-2">
                <Landmark className="size-4" /> {iban ? `Z rachunku bankowego •••• ${ibanLast4(iban)}` : 'Z rachunku bankowego'}
              </span>
            }
            value={formatPLN(fromBank)}
            valueClass={fromBank > 0 ? 'text-fg-accent' : undefined}
          />
          <KeyValueRow label="Razem" value={formatPLN(amountDue)} valueClass="text-base" />
        </div>

        {fromBank > 0 && !missingBank && (
          <p className="rounded-[8px] bg-raised px-4 py-3 text-[13px] text-muted">
            W Portfelu masz {formatPLN(walletBalance)}. Brakujące {formatPLN(fromBank)} zostanie pobrane z Twojego rachunku bankowego.
          </p>
        )}
        {missingBank && (
          <p role="alert" className="rounded-[8px] bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
            W Portfelu brakuje {formatPLN(fromBank)}, a nie masz podanego rachunku bankowego.{' '}
            <Link to="/account" className="underline">
              Dodaj rachunek w „Moje konto”
            </Link>{' '}
            albo doładuj Portfel.
          </p>
        )}

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Anuluj
          </Button>
          <Button className="flex-1" icon={<Check className="size-4" />} loading={payAll.isPending} disabled={missingBank} onClick={onPay}>
            Zapłać {formatPLN(amountDue)}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
