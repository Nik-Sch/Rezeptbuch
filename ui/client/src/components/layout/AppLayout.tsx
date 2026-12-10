import { ReactNode, Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  AppShell,
  Badge,
  Box,
  Burger,
  Button,
  Divider,
  Group,
  Image,
  NavLink,
  Stack,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconArrowBackUp,
  IconBook2,
  IconMessage,
  IconShield,
  IconShoppingCart,
  TablerIcon,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import logo from '../../static/logo.svg';
import logoDark from '../../static/logo-dark.svg';
import logoNoText from '../../static/logo-no-text.svg';
import { getUserInfo } from '../../util/Network';
import { useMobile } from '../helpers/CustomHooks';
import { ColorSchemeControl } from '../helpers/ColorSchemeControl';
import { LanguageSelect } from '../helpers/LanguageSelect';
import LogoutButton from '../helpers/LogoutButton';
import { AppVersion } from '../helpers/AppVersion';
import FeedbackModal from '../FeedbackModal';
import { ShellSlotsContext } from './ShellSlots';
import { classicUrl, isBetaHost } from './beta';
import classes from './AppLayout.module.css';

interface INavItem {
  to: string;
  icon: TablerIcon;
  label: string;
  active: (path: string) => boolean;
}

function BetaBadge() {
  return isBetaHost() ? (
    <Badge size="sm" variant="light">
      Beta
    </Badge>
  ) : null;
}

/** The app frame: navbar (≥ md) or header + drawer (< md), with page slots for both. */
export default function AppLayout({ fallback }: { fallback: ReactNode }) {
  const [t] = useTranslation();
  const mobile = useMobile();
  const { pathname } = useLocation();
  const [opened, { toggle, close }] = useDisclosure();
  const [feedbackOpened, feedback] = useDisclosure();
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  const [navbar, setNavbar] = useState<HTMLDivElement | null>(null);

  useEffect(close, [pathname, close]);

  const navItems: INavItem[] = [
    {
      to: '/',
      icon: IconBook2,
      label: t('recipes'),
      active: (p) => p === '/' || /^\/(recipes|uniqueRecipes)\//.test(p),
    },
    {
      to: '/shoppingList',
      icon: IconShoppingCart,
      label: t('shoppingList'),
      active: (p) => p.startsWith('/shoppingList'),
    },
    ...(getUserInfo()?.admin
      ? [
          {
            to: '/admin',
            icon: IconShield,
            label: t('admin'),
            active: (p: string) => p === '/admin',
          },
        ]
      : []),
  ];

  return (
    <ShellSlotsContext.Provider value={{ header, navbar, menuOpened: opened }}>
      <AppShell
        className={classes.root}
        header={{ height: 60, collapsed: !mobile }}
        navbar={{ width: 255, breakpoint: 'md', collapsed: { mobile: !opened } }}
        classNames={{ navbar: classes.navbar, main: classes.main }}
      >
        <AppShell.Header className="mobile-header">
          <Group h="100%" px="sm" gap="xs" wrap="nowrap">
            <Burger
              className="menu-burger"
              opened={opened}
              onClick={toggle}
              size="sm"
              aria-label={t('menu')}
            />
            <div ref={setHeader} className={classes.headerSlot} />
            <BetaBadge />
            <Link to="/">
              <Image src={logoNoText} h={52} w="auto" alt="logo" />
            </Link>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar className="side-menu">
          <Stack gap="md" flex={1}>
            <Box visibleFrom="md" pos="relative">
              <Link to="/">
                <Image src={logo} className={classes.logo} darkHidden alt="logo" />
                <Image src={logoDark} className={classes.logo} lightHidden alt="logo" />
              </Link>
              <Box pos="absolute" top={0} right={0}>
                <BetaBadge />
              </Box>
            </Box>
            <Stack className="settings" gap="xs" align="flex-start">
              <ColorSchemeControl />
              <Button.Group>
                <LanguageSelect />
                <LogoutButton />
              </Button.Group>
            </Stack>
            <Divider />
            <Stack gap={4}>
              {navItems.map(({ to, icon: Icon, label, active }) => (
                <NavLink
                  key={to}
                  component={Link}
                  to={to}
                  label={label}
                  leftSection={<Icon size={20} />}
                  active={active(pathname)}
                  className={classes.navLink}
                />
              ))}
              {isBetaHost() && (
                <NavLink
                  component="a"
                  href={classicUrl()}
                  label={t('classicDesign')}
                  leftSection={<IconArrowBackUp size={20} />}
                  className={classes.navLink}
                />
              )}
            </Stack>
            <div ref={setNavbar} className="navbar-slot" />
            <Group mt="auto" justify="space-between" wrap="nowrap">
              <AppVersion />
              {getUserInfo() && (
                <Button
                  variant="subtle"
                  color="gray"
                  size="compact-xs"
                  leftSection={<IconMessage size={14} />}
                  onClick={feedback.open}
                >
                  {t('feedback')}
                </Button>
              )}
            </Group>
          </Stack>
        </AppShell.Navbar>

        <AppShell.Main>
          <Suspense fallback={fallback}>
            <Outlet />
          </Suspense>
        </AppShell.Main>
      </AppShell>
      <FeedbackModal opened={feedbackOpened} onClose={feedback.close} />
    </ShellSlotsContext.Provider>
  );
}
