/**
 * Active / inactive toggle button.
 *
 * The state changes immediately (optimistic) and is rolled back when the
 * server refuses the change. A small message below the button explains what
 * went wrong, so the user is never left guessing.
 */
import { useState } from 'react';
import { useOptimisticToggle } from '@/hooks/useOptimisticToggle';
import { Button } from '@/components/ui/Button';

interface ActiveToggleProps<T extends { id: string; isActive: boolean }> {
  record: T;
  queryKeys: readonly (readonly unknown[])[];
  path: string;
  canEdit: boolean;
  /** Label shown when the record is active (the action it triggers). */
  deactivateLabel?: string;
  /** Label shown when the record is inactive. */
  activateLabel?: string;
}

export function ActiveToggle<T extends { id: string; isActive: boolean }>({
  record,
  queryKeys,
  path,
  canEdit,
  deactivateLabel = 'Deactivate',
  activateLabel = 'Activate',
}: ActiveToggleProps<T>) {
  const [message, setMessage] = useState<string | null>(null);

  const mutation = useOptimisticToggle<T>({
    queryKeys,
    path,
    record,
    isActive: !record.isActive,
    onError: (text) => setMessage(text),
  });

  if (!canEdit) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="ghost"
        size="sm"
        loading={mutation.isPending}
        onClick={() => {
          setMessage(null);
          mutation.mutate();
        }}
      >
        {record.isActive ? deactivateLabel : activateLabel}
      </Button>
      {message ? <p className="text-xs text-red-600">{message}</p> : null}
    </div>
  );
}
