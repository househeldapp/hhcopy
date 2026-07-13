import { useCallback, useState } from 'react';

import { useChoreStore, useToastStore } from '../stores';
import { getEarlierOpenSiblings } from '../utils/earlierOpenSiblings';
import { apiErrorAlert } from '../utils/apiErrorAlert';
import type { ChoreInstance } from '../types';

interface CatchUpPrompt {
  choreName: string;
  instanceIds: string[];
}

/**
 * Catch-up revision (Bryson #2, parent popup): when a parent completes or
 * approves ANY instance that has EARLIER still-open siblings, offer to catch
 * those up too. Accepting routes the sibling ids through the existing
 * bulk-complete endpoint (parent catch-up = implicit approval, option d);
 * already-APPROVED siblings never enter the list (finality intact).
 *
 * Screen-owned dialog: the hook returns props for the shared ConfirmDialog
 * so each surface renders it at screen root — never nested inside another
 * modal (PortalSafeModal modal-in-modal misbehaves on iOS). Callers must
 * invoke `maybePrompt` only after any covering modal has closed.
 */
export function useParentCatchUpPrompt() {
  const [prompt, setPrompt] = useState<CatchUpPrompt | null>(null);
  const bulkCompleteOverdue = useChoreStore(s => s.bulkCompleteOverdue);

  // Reads the store imperatively: by the time this runs, the approve/complete
  // response has already replaced the instance objects, so the sibling scan
  // sees fresh statuses.
  const maybePrompt = useCallback((completed: ChoreInstance) => {
    const siblings = getEarlierOpenSiblings(useChoreStore.getState().choreInstances, completed);
    if (siblings.length === 0) return;
    setPrompt({
      choreName: completed.choreName,
      instanceIds: siblings.map(ci => ci.id),
    });
  }, []);

  const handleConfirm = useCallback(async () => {
    const current = prompt;
    if (!current) return;
    setPrompt(null);
    try {
      const { credited, creditedPoints } = await bulkCompleteOverdue(current.instanceIds);
      // UR #6: no per-instance points promise — the guard credits the
      // latest-due sibling only, so show points only when any moved.
      useToastStore
        .getState()
        .show(
          creditedPoints > 0
            ? `${credited} caught up (+${creditedPoints} pts)`
            : `${credited} caught up`,
          'success'
        );
    } catch (err) {
      apiErrorAlert(err, 'Could not catch up');
    }
  }, [prompt, bulkCompleteOverdue]);

  const handleCancel = useCallback(() => setPrompt(null), []);

  const count = prompt?.instanceIds.length ?? 0;
  return {
    maybePrompt,
    // Spread-ready props for the shared ConfirmDialog.
    dialogProps: {
      visible: prompt !== null,
      title: 'Catch up this chore?',
      message: prompt
        ? `There ${count === 1 ? 'is 1 incomplete instance' : `are ${count} incomplete instances`} of "${prompt.choreName}". Catch ${count === 1 ? 'it' : 'them'} up and mark completed?`
        : '',
      confirmLabel: 'Catch up',
      onConfirm: handleConfirm,
      onCancel: handleCancel,
    },
  };
}
