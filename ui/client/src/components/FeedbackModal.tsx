import { useState } from 'react';
import { Button, Group, Modal, Text, Textarea } from '@mantine/core';
import { getHotkeyHandler } from '@mantine/hooks';
import { useTranslation } from 'react-i18next';
import { sendFeedback } from '../util/Network';
import { notify } from '../util/notify';

const MAX_LENGTH = 2000; // the api's limit

export default function FeedbackModal(props: { opened: boolean; onClose: () => void }) {
  const [t] = useTranslation();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const canSend = !sending && message.trim() !== '';

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const ok = await sendFeedback(message);
    setSending(false);
    notify({
      message: ok ? t('feedbackSent') : t('feedbackError'),
      intent: ok ? 'success' : 'danger',
    });
    if (ok) {
      setMessage('');
      props.onClose();
    }
  };

  return (
    <Modal opened={props.opened} onClose={props.onClose} title={t('feedbackTitle')}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Text size="sm" c="dimmed" mb="xs">
          {t('feedbackHint')}
        </Text>
        <Textarea
          autosize
          minRows={4}
          maxRows={12}
          maxLength={MAX_LENGTH}
          data-autofocus
          aria-label={t('feedbackTitle')}
          value={message}
          onChange={(e) => setMessage(e.currentTarget.value)}
          onKeyDown={getHotkeyHandler([['mod+Enter', () => void send()]])}
        />
        <Group justify="space-between" mt="sm">
          <Text size="xs" c="dimmed">
            {message.length}/{MAX_LENGTH}
          </Text>
          <Button type="submit" loading={sending} disabled={message.trim() === ''}>
            {t('feedbackSend')}
          </Button>
        </Group>
      </form>
    </Modal>
  );
}
