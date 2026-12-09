import { useState, useEffect } from 'react';
import { Alert, Button } from '@mantine/core';
import { IconBell, IconBellRinging } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { subscribeUser, useSWSubscribed } from '../serviceWorkerRegistration';
import { usePersistentState } from './helpers/CustomHooks';

export default function AskForNotifications() {
  const [t] = useTranslation();

  const subscribed = useSWSubscribed(true);

  const [denied, setDenied] = usePersistentState(false, 'noNotifications');

  const [showing, setShowing] = useState(false);

  // TODO react19
  useEffect(() => {
    void (async () => {
      if (Notification.permission === 'denied') {
        console.log('[afn] permission denied');
        setShowing(false);
        return;
      }
      if (denied) {
        console.log("[afn] user doesn't want");
        setShowing(false);
        return;
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        console.log('[afn] no push/sw');
        setShowing(false);
        return;
      }
      if (subscribed) {
        console.log('[afn] already subscribed');
        setShowing(false);
        return;
      }
      // check if sw is registered
      const regs = (await navigator.serviceWorker.getRegistrations()).filter(
        (r) => r.active !== null,
      );
      if (regs.length === 0) {
        console.log('[afn] sw not registered');
        setShowing(false);
        return;
      }
      console.log(`[afn] subscribed ${subscribed} ${JSON.stringify(regs)}`);
      setShowing(true);
    })();
  }, [denied, subscribed]);

  if (!showing) {
    return null;
  }

  return (
    <Alert
      className="notification-asker"
      color="blue"
      icon={<IconBell size={20} />}
      title={t('askNotificationsTitle')}
      withCloseButton
      closeButtonLabel={t('close')}
      onClose={() => setDenied(true)}
      mb="md"
    >
      <Button
        variant="light"
        color="green"
        rightSection={<IconBellRinging size={16} />}
        onClick={() => {
          void (async () => {
            const success = await subscribeUser();
            console.log(`[afn] subscribe success: ${success}`);
            if (!success) {
              setShowing(false);
            }
          })();
        }}
      >
        {t('askNotifications')}
      </Button>
    </Alert>
  );
}
