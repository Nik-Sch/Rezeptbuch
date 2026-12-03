import { Classes } from '@blueprintjs/core';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';

export function AppVersion() {
  const [t] = useTranslation();
  return (
    <div className={classNames('app-version', Classes.TEXT_MUTED, Classes.TEXT_SMALL)}>
      {t('version')} {__APP_VERSION__}
    </div>
  );
}
