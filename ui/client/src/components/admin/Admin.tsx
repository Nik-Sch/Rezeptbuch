import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Modal,
  NativeSelect,
  PasswordInput,
  Switch,
  Table,
  Tabs,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconClockPlus, IconKey, IconPlus, IconTrash } from '@tabler/icons-react';
import dayjs from 'dayjs';
import 'dayjs/locale/de';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import relativeTime from 'dayjs/plugin/relativeTime';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import i18n from '../../util/i18n';
import {
  adminGet,
  adminSend,
  IAdminFeedback,
  IAdminGroup,
  IAdminShoppingList,
  IAdminStats,
  IAdminUniqueRecipe,
  IAdminUser,
} from '../../util/Network';
import { notify } from '../../util/notify';

dayjs.extend(localizedFormat);
dayjs.extend(relativeTime);

// new users register into this group until they are assigned one
const PENDING_GROUP = 0;
const EXPIRY_WARNING_SECONDS = 3 * 24 * 60 * 60;

const STATS_COLUMNS: { index: number; value: string; label: string }[] = [
  { index: 0, value: 'ios', label: 'iOS' },
  { index: 0, value: 'android', label: 'Android' },
  { index: 0, value: 'windows', label: 'Windows' },
  { index: 0, value: 'macos', label: 'macOS' },
  { index: 0, value: 'linux', label: 'Linux' },
  { index: 1, value: 'mobile', label: 'Mobile' },
  { index: 1, value: 'desktop', label: 'Desktop' },
  { index: 2, value: 'pwa', label: 'PWA' },
  { index: 2, value: 'browser', label: 'Browser' },
  { index: 3, value: 'beta', label: 'Beta' },
];

function formatTime(seconds: number | null): string {
  return seconds === null ? '–' : dayjs.unix(seconds).locale(i18n.language).format('L LT');
}

function useAdminData<T>(path: string): [T | undefined, () => void, boolean] {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    void adminGet<T>(path).then((result) => {
      setData(result);
      setFailed(result === undefined);
    });
  }, [path]);
  useEffect(reload, [reload]);
  return [data, reload, failed];
}

function showResult(ok: boolean, message: string) {
  notify({ message, intent: ok ? 'success' : 'danger' });
}

function DeleteButton(props: { blockedReason?: string; onClick: () => void }) {
  const [t] = useTranslation();
  const blocked = props.blockedReason !== undefined;
  return (
    <Tooltip label={props.blockedReason ?? t('delete')}>
      <ActionIcon
        variant="subtle"
        color="red"
        aria-label={t('delete')}
        data-disabled={blocked || undefined}
        onClick={blocked ? undefined : props.onClick}
      >
        <IconTrash size={18} />
      </ActionIcon>
    </Tooltip>
  );
}

function confirmDelete(message: string, onConfirm: () => void) {
  modals.openConfirmModal({
    title: message,
    labels: { confirm: i18n.t('delete'), cancel: i18n.t('cancel') },
    confirmProps: { color: 'red' },
    onConfirm,
  });
}

function AdminTable(props: { children: ReactNode }) {
  return (
    <Table.ScrollContainer minWidth={500} mb="lg">
      <Table striped verticalSpacing={4} className="admin-table">
        {props.children}
      </Table>
    </Table.ScrollContainer>
  );
}

interface IUsersProps {
  users?: IAdminUser[];
  groups?: IAdminGroup[];
  reloadUsers: () => void;
  reloadGroups: () => void;
}

function Users({ users, groups, reloadUsers, reloadGroups }: IUsersProps) {
  const [t] = useTranslation();
  const [newGroup, setNewGroup] = useState('');
  const [passwordUser, setPasswordUser] = useState<IAdminUser>();
  const [password, setPassword] = useState('');

  const reload = () => {
    reloadUsers();
    reloadGroups();
  };
  const update = async (user: IAdminUser, change: { groupId?: number; readOnly?: boolean }) => {
    const ok = await adminSend('PATCH', `users/${user.id}`, change);
    if (!ok) showResult(false, t('adminError'));
    reload();
  };
  const addGroup = async () => {
    const ok = await adminSend('POST', 'groups', { name: newGroup });
    showResult(ok, ok ? t('adminGroupCreated') : t('adminError'));
    if (ok) setNewGroup('');
    reloadGroups();
  };
  const remove = (path: string, name: string) =>
    confirmDelete(t('adminConfirmDelete', { name }), () => {
      void adminSend('DELETE', path).then((ok) => {
        showResult(ok, ok ? t('adminDeleted', { name }) : t('adminError'));
        reload();
      });
    });
  const savePassword = async () => {
    if (!passwordUser) return;
    const ok = await adminSend('PUT', `users/${passwordUser.id}/password`, { password });
    showResult(ok, ok ? t('adminPasswordSet') : t('adminError'));
    if (ok) {
      setPasswordUser(undefined);
      setPassword('');
    }
  };

  return (
    <>
      <AdminTable>
        <thead>
          <tr>
            <th>{t('adminUser')}</th>
            <th>{t('adminGroup')}</th>
            <th>{t('adminReadOnly')}</th>
            <th>{t('recipes')}</th>
            <th>{t('adminCreated')}</th>
            <th>{t('adminLastSeen')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users?.map((user) => (
            <tr key={user.id}>
              <td>
                <Group gap={6} wrap="nowrap">
                  {user.user}
                  {user.isAdmin && (
                    <Badge variant="light" size="sm">
                      {t('admin')}
                    </Badge>
                  )}
                  {user.groupId === PENDING_GROUP && (
                    <Badge variant="light" color="orange" size="sm">
                      {t('adminPending')}
                    </Badge>
                  )}
                </Group>
              </td>
              <td>
                <NativeSelect
                  miw="10em"
                  size="xs"
                  value={String(user.groupId)}
                  data={groups?.map((g) => ({ value: String(g.id), label: g.name })) ?? []}
                  onChange={(e) => void update(user, { groupId: Number(e.currentTarget.value) })}
                />
              </td>
              <td>
                <Switch
                  checked={user.readOnly}
                  onChange={(e) => void update(user, { readOnly: e.currentTarget.checked })}
                />
              </td>
              <td>{user.recipeCount}</td>
              <td>{formatTime(user.createdAt)}</td>
              <td>{formatTime(user.lastSeen)}</td>
              <td>
                <Group gap={4} wrap="nowrap">
                  <Tooltip label={t('adminSetPassword')}>
                    <ActionIcon
                      variant="subtle"
                      aria-label={t('adminSetPassword')}
                      onClick={() => setPasswordUser(user)}
                    >
                      <IconKey size={18} />
                    </ActionIcon>
                  </Tooltip>
                  <DeleteButton
                    blockedReason={
                      user.isAdmin
                        ? t('adminCannotDeleteAdmin')
                        : user.recipeCount + user.commentCount + user.categoryCount > 0
                          ? t('adminUserOwnsContent', {
                              recipes: user.recipeCount,
                              comments: user.commentCount,
                              categories: user.categoryCount,
                            })
                          : undefined
                    }
                    onClick={() => remove(`users/${user.id}`, user.user)}
                  />
                </Group>
              </td>
            </tr>
          ))}
        </tbody>
      </AdminTable>

      <AdminTable>
        <thead>
          <tr>
            <th>ID</th>
            <th>{t('adminGroup')}</th>
            <th>{t('adminUsers')}</th>
            <th>{t('recipes')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {groups?.map((group) => (
            <tr key={group.id}>
              <td>{group.id}</td>
              <td>{group.name}</td>
              <td>{group.userCount}</td>
              <td>{group.recipeCount}</td>
              <td>
                <DeleteButton
                  blockedReason={
                    group.id === PENDING_GROUP
                      ? t('adminCannotDeletePending')
                      : group.userCount > 0
                        ? t('adminGroupHasUsers')
                        : undefined
                  }
                  onClick={() => remove(`groups/${group.id}`, group.name)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </AdminTable>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void addGroup();
        }}
      >
        <Group gap="xs" maw={320} mb="lg" wrap="nowrap">
          <TextInput
            flex={1}
            value={newGroup}
            placeholder={t('adminNewGroup')}
            onChange={(e) => setNewGroup(e.currentTarget.value)}
          />
          <ActionIcon
            type="submit"
            size="lg"
            aria-label={t('adminNewGroup')}
            disabled={newGroup.trim() === ''}
          >
            <IconPlus size={18} />
          </ActionIcon>
        </Group>
      </form>

      <Modal
        opened={passwordUser !== undefined}
        title={`${t('adminSetPassword')}: ${passwordUser?.user ?? ''}`}
        onClose={() => setPasswordUser(undefined)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void savePassword();
          }}
        >
          <PasswordInput
            data-autofocus
            autoComplete="new-password"
            value={password}
            placeholder={t('password')}
            onChange={(e) => setPassword(e.currentTarget.value)}
          />
          <Group justify="flex-end" mt="md">
            <Button type="submit" disabled={password.length < 8}>
              {t('save')}
            </Button>
          </Group>
        </form>
      </Modal>
    </>
  );
}

function Stats() {
  const [t] = useTranslation();
  const [stats] = useAdminData<IAdminStats>('stats');
  if (!stats) return null;

  // rows start when visit tracking did, older months would only hold recipe counts
  const tracked = [...Object.keys(stats.visits), ...Object.keys(stats.activeUsers)].sort();
  const months = [...new Set([...tracked, ...Object.keys(stats.recipes)])]
    .filter((month) => tracked.length > 0 && month >= tracked[0])
    .sort((a, b) => b.localeCompare(a));
  const sum = (month: string, index?: number, value?: string) =>
    Object.entries(stats.visits[month] ?? {})
      .filter(([field]) => index === undefined || field.split('|')[index] === value)
      .reduce((total, [, count]) => total + count, 0);

  return (
    <AdminTable>
      <thead>
        <tr>
          <th>{t('adminMonth')}</th>
          <th>{t('adminVisits')}</th>
          {STATS_COLUMNS.map((c) => (
            <th key={c.value}>{c.label}</th>
          ))}
          <th>{t('adminActiveUsers')}</th>
          <th>{t('adminNewRecipes')}</th>
        </tr>
      </thead>
      <tbody>
        {months.map((month) => (
          <tr key={month}>
            <td>{month}</td>
            <td>{sum(month)}</td>
            {STATS_COLUMNS.map((c) => (
              <td key={c.value}>{sum(month, c.index, c.value)}</td>
            ))}
            <td>{stats.activeUsers[month] ?? 0}</td>
            <td>{stats.recipes[month] ?? 0}</td>
          </tr>
        ))}
      </tbody>
    </AdminTable>
  );
}

function ShoppingLists() {
  const [t] = useTranslation();
  const [lists, reload] = useAdminData<IAdminShoppingList[]>('shoppingLists');

  const deleteList = (id: string) =>
    confirmDelete(t('adminConfirmDeleteList'), () => {
      void adminSend('DELETE', `shoppingLists/${id}`).then((ok) => {
        showResult(ok, ok ? t('adminListDeleted') : t('adminError'));
        reload();
      });
    });

  return (
    <AdminTable>
      <thead>
        <tr>
          <th>ID</th>
          <th>{t('adminListName')}</th>
          <th>{t('adminSubscribers')}</th>
          <th>{t('adminItems')}</th>
          <th>{t('adminLastUpdated')}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {lists?.map((list) => (
          <tr key={list.id}>
            <td>
              <Link
                to={`/shoppingLists/${list.id}/${encodeURIComponent(list.subscribers[0]?.name ?? list.id)}`}
              >
                {list.id.slice(0, 8)}
              </Link>
            </td>
            <td>{list.subscribers[0]?.name}</td>
            <td>
              {list.subscribers.length === 0 ? (
                <Badge variant="light" color="orange" size="sm">
                  {t('adminOrphaned')}
                </Badge>
              ) : (
                list.subscribers.map((s) => s.user).join(', ')
              )}
            </td>
            <td>{list.itemCount}</td>
            <td>{formatTime(list.lastUpdated)}</td>
            <td>
              <DeleteButton onClick={() => deleteList(list.id)} />
            </td>
          </tr>
        ))}
      </tbody>
    </AdminTable>
  );
}

function UniqueRecipes() {
  const [t] = useTranslation();
  const [recipes, reload] = useAdminData<IAdminUniqueRecipe[]>('uniqueRecipes');

  const extend = async (id: string) => {
    const ok = await adminSend('POST', `uniqueRecipes/${id}/extend`);
    showResult(ok, ok ? t('adminLinkExtended') : t('adminError'));
    reload();
  };

  return (
    <AdminTable>
      <thead>
        <tr>
          <th>{t('adminTitle')}</th>
          <th>{t('adminExpires')}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {recipes?.map((recipe) => {
          const expiry = dayjs().add(recipe.expiresIn, 'second').locale(i18n.language);
          return (
            <tr key={recipe.id}>
              <td>
                <Link to={`/uniqueRecipes/${recipe.id}`}>{recipe.title ?? recipe.id}</Link>
              </td>
              <td>
                <Tooltip label={expiry.format('L LT')}>
                  <Badge
                    variant="light"
                    size="sm"
                    color={recipe.expiresIn < EXPIRY_WARNING_SECONDS ? 'orange' : 'gray'}
                  >
                    {expiry.fromNow()}
                  </Badge>
                </Tooltip>
              </td>
              <td>
                <Tooltip label={t('adminExtendLink')}>
                  <ActionIcon
                    variant="subtle"
                    aria-label={t('adminExtendLink')}
                    onClick={() => void extend(recipe.id)}
                  >
                    <IconClockPlus size={18} />
                  </ActionIcon>
                </Tooltip>
              </td>
            </tr>
          );
        })}
      </tbody>
    </AdminTable>
  );
}

// shrinks the column to its content, leaving the rest to the message
const NARROW = {
  width: '1%',
  whiteSpace: 'nowrap',
  paddingRight: 'var(--mantine-spacing-md)',
} as const;

function Feedback() {
  const [t] = useTranslation();
  const [feedback, reload] = useAdminData<IAdminFeedback[]>('feedback');

  const remove = async (id: number) => {
    const ok = await adminSend('DELETE', `feedback/${id}`);
    showResult(ok, ok ? t('adminFeedbackDeleted') : t('adminError'));
    reload();
  };

  if (feedback?.length === 0) return <Text c="dimmed">{t('adminNoFeedback')}</Text>;
  return (
    <AdminTable>
      <thead>
        <tr>
          <th style={NARROW}>{t('adminSent')}</th>
          <th style={NARROW}>{t('adminUser')}</th>
          <th>{t('adminMessage')}</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {feedback?.map((entry) => (
          <tr key={entry.id}>
            <td style={NARROW}>{formatTime(entry.createdAt)}</td>
            <td style={NARROW}>{entry.user}</td>
            <td>
              <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                {entry.message}
              </Text>
              <Text size="xs" c="dimmed">
                {entry.path} · {entry.version}
              </Text>
            </td>
            <td>
              <DeleteButton
                onClick={() =>
                  confirmDelete(t('adminConfirmDeleteFeedback'), () => void remove(entry.id))
                }
              />
            </td>
          </tr>
        ))}
      </tbody>
    </AdminTable>
  );
}

export default function Admin() {
  const [t] = useTranslation();
  // loaded here so the users request doubles as the access check (the api enforces it)
  const [users, reloadUsers, denied] = useAdminData<IAdminUser[]>('users');
  const [groups, reloadGroups] = useAdminData<IAdminGroup[]>('groups');
  // the tab is in the url so the feedback push can link to it
  const [params, setParams] = useSearchParams();

  return (
    <div className="main-content admin">
      <Title order={2} mb="md">
        {t('admin')}
      </Title>
      {denied ? (
        <Text c="dimmed">{t('adminNoAccess')}</Text>
      ) : (
        <Tabs
          value={params.get('tab') ?? 'users'}
          onChange={(tab) => setParams(tab ? { tab } : {}, { replace: true })}
          keepMounted={false}
        >
          <Tabs.List mb="md">
            <Tabs.Tab value="users">{t('adminUsers')}</Tabs.Tab>
            <Tabs.Tab value="stats">{t('adminStats')}</Tabs.Tab>
            <Tabs.Tab value="lists">{t('shoppingList')}</Tabs.Tab>
            <Tabs.Tab value="links">{t('adminSharedRecipes')}</Tabs.Tab>
            <Tabs.Tab value="feedback">{t('feedback')}</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="users">
            <Users
              users={users}
              groups={groups}
              reloadUsers={reloadUsers}
              reloadGroups={reloadGroups}
            />
          </Tabs.Panel>
          <Tabs.Panel value="stats">
            <Stats />
          </Tabs.Panel>
          <Tabs.Panel value="lists">
            <ShoppingLists />
          </Tabs.Panel>
          <Tabs.Panel value="links">
            <UniqueRecipes />
          </Tabs.Panel>
          <Tabs.Panel value="feedback">
            <Feedback />
          </Tabs.Panel>
        </Tabs>
      )}
    </div>
  );
}
