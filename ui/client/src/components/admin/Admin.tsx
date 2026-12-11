import {
  Alert,
  Button,
  Classes,
  Dialog,
  DialogBody,
  DialogFooter,
  H2,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  Switch,
  Tab,
  Tabs,
  Tag,
  Tooltip,
} from '@blueprintjs/core';
import dayjs from 'dayjs';
import 'dayjs/locale/de';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import relativeTime from 'dayjs/plugin/relativeTime';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IDarkThemeProps } from '../../App';
import i18n from '../../util/i18n';
import {
  adminGet,
  adminSend,
  IAdminGroup,
  IAdminShoppingList,
  IAdminStats,
  IAdminUniqueRecipe,
  IAdminUser,
} from '../../util/Network';
import { AppToasterTop } from '../../util/toaster';
import { useMobile } from '../helpers/CustomHooks';
import MobileHeader from '../MobileHeader';
import SideMenu, { INavigationLink } from '../SideMenu';
import './Admin.scss';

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
  AppToasterTop.show({ message, intent: ok ? 'success' : 'danger' });
}

function DeleteButton(props: { blockedReason?: string; onClick: () => void }) {
  const [t] = useTranslation();
  // a disabled button gets no hover events, so the span carries the reason
  return (
    <span title={props.blockedReason ?? t('delete')}>
      <Button
        variant="minimal"
        icon="trash"
        intent="danger"
        disabled={props.blockedReason !== undefined}
        onClick={props.onClick}
      />
    </span>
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
  const [toDelete, setToDelete] = useState<{ path: string; name: string }>();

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
  const confirmDelete = async () => {
    if (!toDelete) return;
    const ok = await adminSend('DELETE', toDelete.path);
    showResult(ok, ok ? t('adminDeleted', { name: toDelete.name }) : t('adminError'));
    setToDelete(undefined);
    reload();
  };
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
      <div className="admin-table">
        <HTMLTable compact striped>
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
                  {user.user} {user.isAdmin && <Tag minimal>{t('admin')}</Tag>}
                  {user.groupId === PENDING_GROUP && (
                    <Tag intent="warning" minimal>
                      {t('adminPending')}
                    </Tag>
                  )}
                </td>
                <td>
                  <HTMLSelect
                    className="admin-group-select"
                    minimal
                    value={user.groupId}
                    options={groups?.map((g) => ({ value: g.id, label: g.name })) ?? []}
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
                  <Button
                    variant="minimal"
                    icon="key"
                    title={t('adminSetPassword')}
                    onClick={() => setPasswordUser(user)}
                  />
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
                    onClick={() => setToDelete({ path: `users/${user.id}`, name: user.user })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      </div>

      <div className="admin-table">
        <HTMLTable compact striped>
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
                    onClick={() => setToDelete({ path: `groups/${group.id}`, name: group.name })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      </div>
      <form
        className="admin-new-group"
        onSubmit={(e) => {
          e.preventDefault();
          void addGroup();
        }}
      >
        <InputGroup
          value={newGroup}
          placeholder={t('adminNewGroup')}
          onChange={(e) => setNewGroup(e.currentTarget.value)}
        />
        <Button type="submit" icon="add" disabled={newGroup.trim() === ''} />
      </form>

      <Dialog
        isOpen={passwordUser !== undefined}
        title={`${t('adminSetPassword')}: ${passwordUser?.user ?? ''}`}
        onClose={() => setPasswordUser(undefined)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void savePassword();
          }}
        >
          <DialogBody>
            <InputGroup
              type="password"
              autoComplete="new-password"
              value={password}
              placeholder={t('password')}
              onChange={(e) => setPassword(e.currentTarget.value)}
            />
          </DialogBody>
          <DialogFooter
            actions={
              <Button type="submit" intent="primary" disabled={password.length < 8}>
                {t('save')}
              </Button>
            }
          />
        </form>
      </Dialog>
      <Alert
        isOpen={toDelete !== undefined}
        intent="danger"
        icon="trash"
        confirmButtonText={t('delete')}
        cancelButtonText={t('cancel')}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(undefined)}
      >
        {t('adminConfirmDelete', { name: toDelete?.name ?? '' })}
      </Alert>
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
    <div className="admin-table">
      <HTMLTable compact striped>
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
      </HTMLTable>
    </div>
  );
}

function ShoppingLists() {
  const [t] = useTranslation();
  const [lists, reload] = useAdminData<IAdminShoppingList[]>('shoppingLists');
  const [toDelete, setToDelete] = useState<string>();

  const deleteList = async () => {
    const ok = await adminSend('DELETE', `shoppingLists/${toDelete ?? ''}`);
    showResult(ok, ok ? t('adminListDeleted') : t('adminError'));
    setToDelete(undefined);
    reload();
  };

  return (
    <div className="admin-table">
      <HTMLTable compact striped>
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
                  <Tag intent="warning" minimal>
                    {t('adminOrphaned')}
                  </Tag>
                ) : (
                  list.subscribers.map((s) => s.user).join(', ')
                )}
              </td>
              <td>{list.itemCount}</td>
              <td>{formatTime(list.lastUpdated)}</td>
              <td>
                <DeleteButton onClick={() => setToDelete(list.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </HTMLTable>
      <Alert
        isOpen={toDelete !== undefined}
        intent="danger"
        icon="trash"
        confirmButtonText={t('delete')}
        cancelButtonText={t('cancel')}
        onConfirm={() => void deleteList()}
        onCancel={() => setToDelete(undefined)}
      >
        {t('adminConfirmDeleteList')}
      </Alert>
    </div>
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
    <div className="admin-table">
      <HTMLTable compact striped>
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
                  <Tooltip content={expiry.format('L LT')} placement="top">
                    <Tag
                      minimal
                      intent={recipe.expiresIn < EXPIRY_WARNING_SECONDS ? 'warning' : 'none'}
                    >
                      {expiry.fromNow()}
                    </Tag>
                  </Tooltip>
                </td>
                <td>
                  <Button
                    variant="minimal"
                    icon="time"
                    title={t('adminExtendLink')}
                    onClick={() => void extend(recipe.id)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </HTMLTable>
    </div>
  );
}

export default function Admin(props: IDarkThemeProps) {
  const [t] = useTranslation();
  const mobile = useMobile();
  // loaded here so the users request doubles as the access check (the api enforces it)
  const [users, reloadUsers, denied] = useAdminData<IAdminUser[]>('users');
  const [groups, reloadGroups] = useAdminData<IAdminGroup[]>('groups');

  const navigationLinks: INavigationLink[] = [
    { to: '/', icon: 'git-repo', text: t('recipes') },
    { to: '/shoppingList', icon: 'shopping-cart', text: t('shoppingList') },
    { to: '/admin', icon: 'shield', text: t('admin'), active: true },
  ];

  return (
    <>
      {mobile && <MobileHeader darkThemeProps={props} navigationLinks={navigationLinks} />}
      <div className="body">
        {mobile || <SideMenu darkModeProps={props} currentNavigation="admin" />}
        <div className="main-content admin">
          <H2>{t('admin')}</H2>
          {denied ? (
            <p className={Classes.TEXT_MUTED}>{t('adminNoAccess')}</p>
          ) : (
            <Tabs id="admin-tabs" renderActiveTabPanelOnly size={mobile ? 'medium' : 'large'}>
              <Tab
                id="users"
                title={t('adminUsers')}
                panel={
                  <Users
                    users={users}
                    groups={groups}
                    reloadUsers={reloadUsers}
                    reloadGroups={reloadGroups}
                  />
                }
              />
              <Tab id="stats" title={t('adminStats')} panel={<Stats />} />
              <Tab id="lists" title={t('shoppingList')} panel={<ShoppingLists />} />
              <Tab id="links" title={t('adminSharedRecipes')} panel={<UniqueRecipes />} />
            </Tabs>
          )}
        </div>
      </div>
    </>
  );
}
