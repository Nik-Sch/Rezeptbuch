import { Classes } from '@blueprintjs/core';
import classNames from 'classnames';

export function AppVersion() {
  return (
    <div className={classNames('app-version', Classes.TEXT_MUTED, Classes.TEXT_SMALL)}>
      {__APP_VERSION__}
    </div>
  );
}
