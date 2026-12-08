import React from 'react';
import { Divider, Classes, Icon, IconName, ButtonGroup } from '@blueprintjs/core';
import { useTranslation } from 'react-i18next';
import logoDark from '../static/logo-dark.svg';
import logo from '../static/logo.svg';

import './SideMenu.scss';
import { IDarkThemeProps } from '../App';
import { useMobile } from './helpers/CustomHooks';
import { Link } from 'react-router-dom';
import classNames from 'classnames';
import { DarkModeSwitch } from './helpers/DarkModeSwitch';
import { LanguageSelect } from './helpers/LanguageSelect';
import LogoutButton from './helpers/LogoutButton';
import { AppVersion } from './helpers/AppVersion';
import { BetaLink } from './BetaBanner';
import { getUserInfo } from '../util/Network';

export type Counts = Record<number, number>;

export interface INavigationLink {
  to: string;
  icon: IconName;
  text: string;
  active?: boolean;
}

export function NavigationLinks(props: { navigationLinks: INavigationLink[] }) {
  const mobile = useMobile();
  const [t] = useTranslation();
  const links = props.navigationLinks;
  const withAdmin =
    getUserInfo()?.admin && !links.some((nav) => nav.to === '/admin')
      ? [...links, { to: '/admin', icon: 'shield' as const, text: t('admin') }]
      : links;

  return (
    <>
      {withAdmin.map((nav) => (
        <div className="navigation-link" key={nav.to}>
          <Link
            to={nav.to}
            className={classNames(
              Classes.BUTTON,
              Classes.FILL,
              Classes.ALIGN_LEFT,
              Classes.MINIMAL,
              mobile ? Classes.LARGE : '',
              nav.active ? Classes.INTENT_PRIMARY : '',
            )}
            role="button"
          >
            <Icon icon={nav.icon} />
            <span className={Classes.BUTTON_TEXT}>{nav.text}</span>
          </Link>
        </div>
      ))}
    </>
  );
}

export interface ISideMenuProps {
  darkModeProps: IDarkThemeProps;
  children?: React.ReactNode;
  currentNavigation: 'recipes' | 'shopping-list' | 'admin';
}

export default function SideMenu(props: ISideMenuProps) {
  const [t] = useTranslation();

  const menuLinks: INavigationLink[] = [
    {
      to: '/',
      icon: 'git-repo',
      text: t('recipes'),
      active: props.currentNavigation === 'recipes',
    },
    {
      to: '/shoppingList',
      icon: 'shopping-cart',
      text: t('shoppingList'),
      active: props.currentNavigation === 'shopping-list',
    },
    ...(props.currentNavigation === 'admin'
      ? [{ to: '/admin', icon: 'shield' as const, text: t('admin'), active: true }]
      : []),
  ];

  return (
    <div className="side-menu-wrapper">
      <div className="side-menu">
        <Link to="/">
          <img
            src={props.darkModeProps.darkTheme ? logoDark : logo}
            className="App-logo"
            alt="logo"
          />
        </Link>

        <div className="settings">
          <DarkModeSwitch {...props.darkModeProps} />
          <ButtonGroup>
            <LanguageSelect className="language-select" />
            <LogoutButton />
          </ButtonGroup>
        </div>
        <Divider className="menu-item" />

        <NavigationLinks navigationLinks={menuLinks} />
        <BetaLink />

        {typeof props.children !== 'undefined' && <Divider className="menu-item" />}
        {props.children}
        <AppVersion />
      </div>
    </div>
  );
}
