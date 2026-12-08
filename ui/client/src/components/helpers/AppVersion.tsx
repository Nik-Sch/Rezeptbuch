import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

export function AppVersion() {
  const [t] = useTranslation();
  return (
    <Text className="app-version" size="xs" c="dimmed">
      {t('version')} {__APP_VERSION__}
    </Text>
  );
}
