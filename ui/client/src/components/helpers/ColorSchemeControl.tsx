import {
  Center,
  MantineColorScheme,
  SegmentedControl,
  useMantineColorScheme,
  VisuallyHidden,
} from '@mantine/core';
import { IconDeviceDesktop, IconMoon, IconSun } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

export function ColorSchemeControl() {
  const [t] = useTranslation();
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const options = [
    { value: 'auto', icon: IconDeviceDesktop, label: t('themeAuto') },
    { value: 'light', icon: IconSun, label: t('themeLight') },
    { value: 'dark', icon: IconMoon, label: t('themeDark') },
  ];
  return (
    <SegmentedControl
      className="color-scheme-control"
      fullWidth
      value={colorScheme}
      onChange={(value) => setColorScheme(value as MantineColorScheme)}
      data={options.map(({ value, icon: Icon, label }) => ({
        value,
        label: (
          <Center title={label}>
            <Icon size={18} />
            <VisuallyHidden>{label}</VisuallyHidden>
          </Center>
        ),
      }))}
    />
  );
}
