/**
 * Confirms the cancellation of an invoice or a purchase.
 *
 * Nothing is deleted: the invoice stays in the book, the stock goes back and
 * the payments are marked as reversed. The reason is asked for, because it is
 * the only note that stays with the cancelled record.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiSendData, ApiError } from '@/lib/apiClient';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormErrorBanner, TextArea } from '@/components/ui/Form';

interface CancelDocumentProps {
  /** The kind of document, used for the wording of the dialog. */
  kind: 'sale' | 'purchase';
  /** The id of the invoice or the purchase that is being cancelled. */
  documentId: string;
  /** The number of the invoice or the bill, shown in the dialog. */
  referenceNumber: string;
  open: boolean;
  onClose: () => void;
}

export function CancelDocumentForm({
  kind,
  documentId,
  referenceNumber,
  open,
  onClose,
}: CancelDocumentProps) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const path = kind === 'sale' ? 'sales' : 'purchases';

  const mutation = useMutation({
    mutationFn: async () => {
      return apiSendData(`${path}/${documentId}/cancel`, 'POST', {
        reason: reason.trim() || null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [path] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
      setReason('');
      onClose();
    },
    onError: (caught) => {
      if (caught instanceof ApiError) {
        setError(caught.message);
      } else {
        setError(`The ${kind} could not be cancelled.`);
      }
    },
  });

  return (
    <Modal
      open={open}
      title={kind === 'sale' ? 'Cancel invoice' : 'Cancel purchase'}
      description={`${referenceNumber} stays in the book, but the stock goes back and the payments are marked as reversed.`}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Cancelling...' : 'Cancel it'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <FormErrorBanner message={error} /> : null}

        <Field label="Reason" htmlFor="cancel-reason" hint="Kept with the cancelled record.">
          <TextArea
            id="cancel-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            placeholder="For example: the customer changed their mind"
          />
        </Field>
      </div>
    </Modal>
  );
}
