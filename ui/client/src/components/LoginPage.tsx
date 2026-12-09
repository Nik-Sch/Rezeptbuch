import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Anchor,
  Box,
  Button,
  Center,
  Group,
  Image,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
  Transition,
} from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { loginToRecipes, createAccount, getUserInfo } from '../util/Network';
import { notify } from '../util/notify';
import { ColorSchemeControl } from './helpers/ColorSchemeControl';
import { LanguageSelect } from './helpers/LanguageSelect';
import logo from '../static/logo.svg';
import logoDark from '../static/logo-dark.svg';

export default function LoginPage(props: { setAuthenticated: (success: boolean) => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [t] = useTranslation();

  // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
  const from = (location.state?.from?.pathname as string) ?? '/';

  useEffect(() => {
    if (typeof getUserInfo() !== 'undefined') {
      props.setAuthenticated(true);
      void navigate(from, { replace: true });
    }
  });

  const [login, setLogin] = useState(true); // false: register
  const [details, setDetails] = useState({ username: '', password: '', password2: '' });
  const [visited, setVisited] = useState({ username: false, password: false, password2: false });
  const usernameWarning = visited.username && details.username.trim() === '';
  const passwordWarning = visited.password && details.password.trim() === '';
  const password2Warning =
    visited.password2 &&
    (details.password2.trim() === '' || details.password !== details.password2);
  const password2WarningText =
    visited.password2 && details.password2.trim() === '' ? t('required') : t('noMatch');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [wrongCredentials, setWrongCredentials] = useState(false);

  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    void (async () => {
      if (login) {
        if (details.username.trim() === '' || details.password.trim() === '') {
          setVisited({ username: true, password: true, password2: true });
          return;
        }
        setIsSubmitting(true);
        const success = await loginToRecipes(details.username, details.password);
        if (success) {
          props.setAuthenticated(true);
          void navigate(from, { replace: true });
        } else {
          setWrongCredentials(true);
        }
      } else {
        if (
          details.username.trim() === '' ||
          details.password.trim() === '' ||
          details.password !== details.password2
        ) {
          setVisited({ username: true, password: true, password2: true });
          return;
        }
        setIsSubmitting(true);
        const created = await createAccount(details.username, details.password);
        if (created === true) {
          notify({ message: t('accountCreated'), intent: 'success' });
          const success = await loginToRecipes(details.username, details.password);
          if (success) {
            props.setAuthenticated(true);
            void navigate(from, { replace: true });
          } else {
            notify({ message: t('accountError'), intent: 'danger' });
          }
        } else if (typeof created === 'string') {
          notify({
            message: t('accountErrorServer', { message: created }),
            intent: 'warning',
          });
        } else {
          notify({ message: t('accountError'), intent: 'warning' });
        }
      }
      setIsSubmitting(false);
    })();
  };

  const field = (key: keyof typeof details) => ({
    id: key,
    value: details[key],
    disabled: isSubmitting,
    size: 'md',
    onBlur: () => setVisited((visited) => ({ ...visited, [key]: true })),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.currentTarget.value;
      setDetails((details) => ({ ...details, [key]: value }));
    },
  });

  return (
    <Center mih="100dvh" p="md">
      <Paper className="login" withBorder shadow="sm" p="xl" w="100%" maw={420}>
        <Group justify="space-between" align="flex-start" mb="md" wrap="nowrap">
          <Box maw={180}>
            <Image src={logo} darkHidden alt="logo" />
            <Image src={logoDark} lightHidden alt="logo" />
          </Box>
          <Stack className="settings" gap="xs" align="flex-end">
            <ColorSchemeControl />
            <LanguageSelect />
          </Stack>
        </Group>
        <Title order={1} mb="md">
          {login ? t('loginTitle') : t('createAccount')}
        </Title>
        {wrongCredentials && (
          <Alert
            className="error-callout"
            color="red"
            mb="md"
            withCloseButton
            onClose={() => setWrongCredentials(false)}
          >
            {t('wrongCredentials')}
          </Alert>
        )}
        <form onSubmit={handleSubmit}>
          <Stack gap="sm">
            <TextInput
              {...field('username')}
              label={t('username')}
              placeholder={t('username')}
              autoComplete="username"
              error={usernameWarning && t('required')}
            />
            <PasswordInput
              {...field('password')}
              label={t('password')}
              placeholder={t('password')}
              autoComplete={login ? 'current-password' : 'new-password'}
              error={passwordWarning && t('required')}
            />
            <Transition mounted={!login} transition="fade-down" duration={200}>
              {(styles) => (
                <PasswordInput
                  {...field('password2')}
                  style={styles}
                  label={t('passwordRepeat')}
                  placeholder={t('password')}
                  autoComplete="new-password"
                  error={password2Warning && password2WarningText}
                />
              )}
            </Transition>
            <Button type="submit" size="md" mt="xs" fullWidth loading={isSubmitting}>
              {login ? t('login') : t('create')}
            </Button>
            <Group justify="flex-end" align="baseline" gap={5}>
              {login && (
                <Text size="sm" c="dimmed">
                  {t('new')}
                </Text>
              )}
              <Anchor
                component="button"
                type="button"
                size="sm"
                className="toggle-button"
                onClick={() => setLogin((l) => !l)}
              >
                {login ? t('createAccount') : t('alreadyAccount')}
              </Anchor>
            </Group>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
