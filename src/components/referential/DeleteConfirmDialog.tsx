'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiErrorMessage } from '@/components/referential/fields';
import { Alert } from '@/components/ui/Alert';
import { TextField } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';

/**
 * Suppression confirmée par la saisie d'un code (compagnie, agence…) : le bouton ne s'active qu'une fois le code exact
 * saisi (casse ignorée). Avertissement en tête ; une erreur du serveur (ex. 409 : élément encore utilisé) s'affiche
 * dans la fenêtre, jamais en toast. L'API reste seule juge.
 */
export function DeleteConfirmDialog({
  open,
  title,
  warning,
  code,
  remove,
  successMessage,
  invalidate = [],
  onClose,
}: {
  open: boolean;
  title: string;
  /** Conséquences de la suppression (texte de l'avertissement). */
  warning: string;
  /** Code à saisir pour confirmer. */
  code: string;
  /** Appel de suppression ; les requêtes `['referential']` sont rafraîchies après succès. */
  remove: () => Promise<unknown>;
  successMessage: string;
  /** Autres requêtes à rafraîchir après succès (en plus de `['referential']`). */
  invalidate?: readonly (readonly unknown[])[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState('');
  const [serverError, setServerError] = useState<string>();

  useEffect(() => {
    setTyped('');
    setServerError(undefined);
  }, [open, code]);

  const mutation = useMutation({
    mutationFn: remove,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['referential'] });
      for (const queryKey of invalidate) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
      toast(successMessage, 'ok');
      onClose();
    },
    onError: (err) => setServerError(apiErrorMessage(err, t('referential.delete.error'), t)),
  });

  const matches = typed.trim().toUpperCase() === code.toUpperCase();

  return (
    <Modal
      open={open}
      dismissOnBackdrop={false}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-outline" onClick={onClose}>
            {t('form.cancel')}
          </button>
          <button
            type="button"
            className="btn-primary btn-danger"
            disabled={!matches || mutation.isPending}
            onClick={() => {
              setServerError(undefined);
              mutation.mutate();
            }}
          >
            <Trash2 size={15} aria-hidden="true" />
            {t('referential.delete.submit')}
          </button>
        </>
      }
    >
      <div className="rf-delete-body">
        {serverError ? (
          <Alert tone="ko" onDismiss={() => setServerError(undefined)}>
            {serverError}
          </Alert>
        ) : null}
        <Alert tone="warn">{warning}</Alert>
        <TextField label={t('referential.delete.confirmLabel').replace('{code}', code)} value={typed} onChange={setTyped} placeholder={code} />
      </div>
    </Modal>
  );
}
