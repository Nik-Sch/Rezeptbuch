import { AnchorButton, Button, Callout, H4 } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import { usePersistentState } from './helpers/CustomHooks';
import { localStorageBetaBannerDismissed } from '../util/StorageKeys';

import './BetaBanner.scss';

export default function BetaBanner() {
  const [t] = useTranslation();
  const [dismissed, setDismissed] = usePersistentState(false, localStorageBetaBannerDismissed);
  if (dismissed) return null;

  const { protocol, host } = window.location;
  const betaUrl = `${protocol}//beta.${host.replace(/^www\./, '')}`;

  return (
    <Callout intent="primary" icon="new-object" className="beta-banner">
      <div className="title-wrapper">
        <H4>{t('betaBannerTitle')}</H4>
        <Button
          variant="minimal"
          icon="cross"
          aria-label={t('dismiss')}
          onClick={() => setDismissed(true)}
        />
      </div>
      <p>{t('betaBannerText')}</p>
      <AnchorButton text={t('betaBannerButton')} href={betaUrl} intent="primary" endIcon="share" />
    </Callout>
  );
}
