import { AnchorButton, Button, Callout, H4 } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import { useMobile, usePersistentState } from './helpers/CustomHooks';
import { localStorageBetaBannerDismissed } from '../util/StorageKeys';

import './BetaBanner.scss';

/** The current page on the beta host, or undefined where there is no beta (dev, beta itself). */
function betaUrl(): string | undefined {
  const { protocol, hostname, host, pathname, search } = window.location;
  if (/^(localhost|[\d.]+|\[.*\])$/.test(hostname) || hostname.startsWith('beta.')) {
    return undefined;
  }
  return `${protocol}//beta.${host}${pathname}${search}`;
}

export function BetaLink() {
  const [t] = useTranslation();
  const mobile = useMobile();
  const url = betaUrl();
  if (!url) return null;
  return (
    <AnchorButton
      className="beta-link"
      href={url}
      icon="lab-test"
      text={t('betaLink')}
      variant="minimal"
      intent="primary"
      fill
      alignText="left"
      size={mobile ? 'large' : 'medium'}
    />
  );
}

export default function BetaBanner() {
  const [t] = useTranslation();
  const [dismissed, setDismissed] = usePersistentState(false, localStorageBetaBannerDismissed);
  const url = betaUrl();
  if (!url || dismissed) return null;
  return (
    <Callout intent="primary" icon="lab-test" className="beta-banner">
      <div className="title-wrapper">
        <H4>{t('betaTitle')}</H4>
        <Button
          variant="minimal"
          icon="cross"
          aria-label={t('dismiss')}
          onClick={() => setDismissed(true)}
        />
      </div>
      <p>{t('betaText')}</p>
      <AnchorButton href={url} text={t('betaLink')} intent="primary" endIcon="arrow-right" />
    </Callout>
  );
}
