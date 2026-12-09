import { useState } from 'react';
import { ActionIcon, Button, Group, Modal, Text } from '@mantine/core';
import { IconShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { notify } from '../../util/notify';
import i18n from '../../util/i18n';
import { getUniqueRecipeLink, IRecipe, IRecipeWithIngredientId } from '../../util/Network';

export async function shareLink(link?: string) {
  const url = link ?? document.location.href;
  if ('share' in navigator) {
    await navigator.share({ title: document.title, url });
  } else if ('clipboard' in navigator) {
    await (navigator as Navigator).clipboard.writeText(url);
    notify({ message: i18n.t('linkCopied') });
  } else {
    notify({ message: i18n.t('linkDidntCopied'), intent: 'warning' });
  }
}

/** Shares the recipe with or without an account; `compact` is the header icon. */
export default function ShareButton(props: {
  recipe: IRecipe | IRecipeWithIngredientId;
  compact?: boolean;
}) {
  const [t] = useTranslation();
  const [opened, setOpened] = useState(false);

  const shareUnique = async () => {
    const link = await getUniqueRecipeLink(props.recipe);
    if (typeof link === 'undefined') {
      notify({ message: t('uniqueLinkError'), intent: 'danger' });
    } else {
      await shareLink(link);
    }
    setOpened(false);
  };

  return (
    <>
      <Modal opened={opened} onClose={() => setOpened(false)} title={t('shareOptionTitle')}>
        <Text size="sm">{t('shareOptions')}</Text>
        <Group justify="flex-end" gap="xs" mt="md">
          <Button
            variant="light"
            onClick={() => {
              void shareLink();
              setOpened(false);
            }}
          >
            {t('shareLink')}
          </Button>
          <Button onClick={() => void shareUnique()}>{t('shareRO')}</Button>
        </Group>
      </Modal>
      {props.compact ? (
        <ActionIcon
          variant="subtle"
          size="lg"
          aria-label={t('share')}
          onClick={() => setOpened(true)}
        >
          <IconShare size={22} />
        </ActionIcon>
      ) : (
        <Button
          variant="default"
          leftSection={<IconShare size={16} />}
          onClick={() => setOpened(true)}
        >
          {t('share')}
        </Button>
      )}
    </>
  );
}
