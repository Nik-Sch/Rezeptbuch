import { Button, Tooltip } from '@mantine/core';
import { IconLogout } from '@tabler/icons-react';
import { logout, getUserInfo } from '../../util/Network';
import { useNavigate } from 'react-router-dom';
import { useOnline } from './CustomHooks';
import { useTranslation } from 'react-i18next';

export default function LogoutButton() {
  const navigate = useNavigate();
  const online = useOnline();
  const { t } = useTranslation();
  if (typeof getUserInfo() === 'undefined') {
    return null;
  }

  return (
    <Tooltip label={online ? t('logout') : t('tooltipOffline')}>
      <Button
        className="logout-button"
        color="orange"
        size="sm"
        px={10}
        aria-label={t('logout')}
        // data-disabled keeps the tooltip working
        data-disabled={!online || undefined}
        onClick={() => {
          if (online) {
            void (async () => {
              await logout();
              void navigate('/login');
            })();
          }
        }}
      >
        <IconLogout size={18} />
      </Button>
    </Tooltip>
  );
}
