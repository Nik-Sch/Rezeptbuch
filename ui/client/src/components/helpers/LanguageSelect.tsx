import { Button, Menu } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { availableLanguages } from '../../util/i18n';
import './LanguageSelect.scss';

const flag = (key: string) => <span className={`fi fi-${key === 'en' ? 'gb' : key}`} />;

export function LanguageSelect() {
  const [, i18n] = useTranslation();
  const selected = availableLanguages.find((v) => i18n.language.startsWith(v.key));

  return (
    <Menu position="bottom-start">
      <Menu.Target>
        <Button
          className="language-select"
          variant="default"
          size="xs"
          rightSection={<IconChevronDown size={14} />}
          aria-label={selected?.name}
        >
          {selected && flag(selected.key)}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {availableLanguages.map((lang) => (
          <Menu.Item
            key={lang.key}
            leftSection={flag(lang.key)}
            onClick={() => void i18n.changeLanguage(lang.key)}
          >
            {lang.name}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
