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

function Users() {
  const [t] = useTranslation();
  const [users, reloadUsers] = useAdminData<IAdminUser[]>('users');
  const [groups, reloadGroups] = useAdminData<IAdminGroup[]>('groups');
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
            </tr>
          </thead>
          <tbody>
            {groups?.map((group) => (
              <tr key={group.id}>
                <td>{group.id}</td>
                <td>{group.name}</td>
                <td>{group.userCount}</td>
                <td>{group.recipeCount}</td>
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
              <td>
                {list.subscribers.length === 0 ? (
                  <Tag intent="warning" minimal>
                    {t('adminOrphaned')}
                  </Tag>
                ) : (
                  list.subscribers.map((s) => `${s.user} (${s.name})`).join(', ')
                )}
              </td>
              <td>{list.itemCount}</td>
              <td>{formatTime(list.lastUpdated)}</td>
              <td>
                <Button
                  variant="minimal"
                  icon="trash"
                  intent="danger"
                  onClick={() => setToDelete(list.id)}
                />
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
  const [recipes] = useAdminData<IAdminUniqueRecipe[]>('uniqueRecipes');

  return (
    <div className="admin-table">
      <HTMLTable compact striped>
        <thead>
          <tr>
            <th>{t('adminTitle')}</th>
            <th>{t('adminExpires')}</th>
          </tr>
        </thead>
        <tbody>
          {recipes?.map((recipe) => (
            <tr key={recipe.id}>
              <td>
                <Link to={`/uniqueRecipes/${recipe.id}`}>{recipe.title ?? recipe.id}</Link>
              </td>
              <td>{dayjs().add(recipe.expiresIn, 'second').locale(i18n.language).fromNow()}</td>
            </tr>
          ))}
        </tbody>
      </HTMLTable>
    </div>
  );
}

export default function Admin(props: IDarkThemeProps) {
  const [t] = useTranslation();
  const mobile = useMobile();
  // the users request doubles as the access check; the api enforces it
  const [, , denied] = useAdminData<IAdminUser[]>('users');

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
              <Tab id="users" title={t('adminUsers')} panel={<Users />} />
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
