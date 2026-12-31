import { useEffect, useRef, useState } from 'react';
import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import recipesHandler from '../../util/Network';
import { notify } from '../../util/notify';
import ImagePart from './ImagePart';
import { MAX_RECIPE_IMAGES } from './useImageUpload';

interface Props {
  recipeId: number;
  saved: string[];
  online: boolean;
  onClose: () => void;
}

function discard(name: string) {
  void recipesHandler.deleteImage(name).catch(() => false);
}

export function ContributionDialog({ recipeId, saved, online, onClose }: Props) {
  const [t] = useTranslation();
  const [draft, setDraft] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const uploads = useRef(new Set<string>());
  const mounted = useRef(false);
  const pending = draft.filter((name) => !saved.includes(name));
  const remaining = MAX_RECIPE_IMAGES - saved.length - pending.length;

  useEffect(() => {
    const names = uploads.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      names.forEach(discard);
      names.clear();
    };
  }, []);

  const trackUploads = (names: string[]) => {
    for (const name of names) {
      if (saved.includes(name)) {
        notify({ message: t('duplicateImage'), intent: 'warning' });
      } else if (mounted.current) {
        uploads.current.add(name);
      } else {
        discard(name);
      }
    }
  };

  const submit = async () => {
    setSaving(true);
    // Navigation must not delete files while the API is attaching them.
    pending.forEach((name) => uploads.current.delete(name));
    const status = await recipesHandler.appendImages(recipeId, pending).catch(() => 0);
    if (status === 200) {
      notify({ message: t('contributionSaved'), intent: 'success' });
      onClose();
    } else {
      trackUploads(pending);
      setSaving(false);
      notify({
        message: t(status === 409 ? 'contributionConflict' : 'contributionFailed'),
        intent: 'warning',
      });
    }
  };

  return (
    <Modal
      opened
      title={t('contributeImages')}
      onClose={() => !saving && !busy && onClose()}
      withCloseButton={!saving && !busy}
    >
      <Stack gap="sm">
        <Text size="sm">{t('contributionOwner')}</Text>
        <div inert={busy || saving || !online}>
          <ImagePart
            editable
            images={pending}
            saved={saved}
            setImages={(update) => setDraft(update(pending))}
            onBusyChange={setBusy}
            onUploaded={trackUploads}
          />
        </div>
        <Text size="sm" c={remaining < 0 || !online ? 'red' : 'dimmed'} aria-live="polite">
          {!online
            ? t('tooltipOffline')
            : remaining < 0
              ? t('contributionConflict')
              : t('imageSpaces', { remaining, max: MAX_RECIPE_IMAGES })}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" disabled={saving || busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            loading={saving}
            disabled={!online || busy || !pending.length || remaining < 0}
            onClick={() => void submit()}
          >
            {t('contributeImages')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
