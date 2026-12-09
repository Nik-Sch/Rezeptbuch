import { useState, useEffect, useCallback } from 'react';
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Collapse,
  Group,
  Loader,
  Menu,
  Modal,
  Radio,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import {
  IconChevronDown,
  IconChevronRight,
  IconCloudOff,
  IconCopy,
  IconDeviceMobile,
  IconLink,
  IconPlus,
  IconShare,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { modals } from '@mantine/modals';
import { usePersistentState, useMobile } from './helpers/CustomHooks';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { localStorageShoppingList } from '../util/StorageKeys';
import recipesHandler, {
  getShoppingLists,
  getShoppingListUrl,
  getUserInfo,
  updateShoppingItem,
  updateShoppingLists,
} from '../util/Network';
import update from 'immutability-helper';
import { v4 as uuidv4 } from 'uuid';
import { useNavigate, useParams } from 'react-router-dom';
import { shareLink } from './recipe/ShareButton';
import { notify } from '../util/notify';
import { ShellHeader } from './layout/ShellSlots';
import { LineListEditor } from './helpers/LineListEditor';
import classes from './ShoppingList.module.css';

export interface IShoppingItem {
  text: string;
  checked: boolean;
  addedTime: string;
  id: string;
  position: number;
}

type SyncState = 'initial-fetch' | 'uploading' | 'synced' | 'offline';

export interface ISingleShoppingList {
  items: IShoppingItem[];
  name?: string;
}

export interface IShoppingListState {
  lists: Record<string, ISingleShoppingList>;
  showChecked: boolean;
  active: string;
  version?: number;
}

const byPosition = (a: IShoppingItem, b: IShoppingItem) => a.position - b.position;
/** empty lines stay on this device until they get text */
const isSynced = (item: IShoppingItem) => item.text.trim() !== '';

const defaultShoppingList: ISingleShoppingList = {
  items: [],
  name: 'Private',
};

const itemsToBeAdded: string[] = [];
export function addShoppingItems(items: string[]) {
  itemsToBeAdded.push(...items);
}

export function getShoppingListShareLink(listKey: string, listName?: string) {
  return `${document.location.origin}/shoppingLists/${listKey}/${listName ?? ''}`;
}

/** Extracts key and name from a shopping list share link (any origin). */
export function parseShoppingListShareLink(
  link: string,
): { key: string; name: string } | undefined {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return undefined;
  }
  const match = /^\/shoppingLists\/([^/]+)\/([^/]*)\/?$/.exec(url.pathname);
  if (match === null) {
    return undefined;
  }
  try {
    return { key: decodeURIComponent(match[1]), name: decodeURIComponent(match[2]) };
  } catch {
    return undefined;
  }
}

/** Switches, creates, joins and deletes lists. */
function ListSwitcher(props: {
  parentState: IShoppingListState;
  onItemSelect: (key: string, value: ISingleShoppingList) => void;
  onItemDelete: (key: string) => void;
}) {
  const { parentState } = props;
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinLink, setJoinLink] = useState('');
  const parsedJoinLink = parseShoppingListShareLink(joinLink);
  const joinInvalid = joinLink !== '' && typeof parsedJoinLink === 'undefined';
  const listName = (key: string) => parentState.lists[key]?.name ?? 'Private';

  const closeJoin = () => {
    setJoinOpen(false);
    setJoinLink('');
  };

  const joinSharedList = () => {
    if (typeof parsedJoinLink === 'undefined') {
      return;
    }
    props.onItemSelect(parsedJoinLink.key, {
      items: parentState.lists[parsedJoinLink.key]?.items ?? [],
      name: parsedJoinLink.name,
    });
    closeJoin();
  };

  const createNewList = () => {
    props.onItemSelect(uuidv4(), { items: [], name: newListName });
    setNewListName('');
    setCreateOpen(false);
  };

  const confirmDelete = (key: string) =>
    modals.openConfirmModal({
      title: t('deleteShoppingList', { name: listName(key) }),
      children: <Text size="sm">{t('deleteShoppingListBody')}</Text>,
      labels: { confirm: t('delete'), cancel: t('cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => props.onItemDelete(key),
    });

  return (
    <Group gap="xs" wrap="nowrap" className={classes.switcher}>
      <Menu position="bottom-start" width={260}>
        <Menu.Target>
          <UnstyledButton className={classes.listButton}>
            <Title order={2} className={classes.listTitle}>
              {t('shoppingListName', { name: listName(parentState.active) })}
            </Title>
            <IconChevronDown size={20} />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          {Object.keys(parentState.lists)
            .toSorted((a, b) => listName(a).localeCompare(listName(b)))
            .map((key) => (
              <Menu.Item
                key={key}
                onClick={() => props.onItemSelect(key, parentState.lists[key])}
                data-active={key === parentState.active || undefined}
                rightSection={
                  key === getUserInfo()?.username ? undefined : (
                    <ActionIcon
                      component="span"
                      variant="subtle"
                      color="gray"
                      size="sm"
                      aria-label={t('delete')}
                      onClick={(e) => {
                        e.stopPropagation();
                        confirmDelete(key);
                      }}
                    >
                      <IconX size={14} />
                    </ActionIcon>
                  )
                }
              >
                {listName(key)}
              </Menu.Item>
            ))}
        </Menu.Dropdown>
      </Menu>
      <Tooltip label={t('createNewShoppingList')}>
        <ActionIcon
          variant="light"
          size="lg"
          aria-label={t('createNewShoppingList')}
          onClick={() => setCreateOpen(true)}
        >
          <IconPlus size={20} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t('addSharedList')}>
        <ActionIcon
          variant="default"
          size="lg"
          aria-label={t('addSharedList')}
          onClick={() => setJoinOpen(true)}
        >
          <IconLink size={20} />
        </ActionIcon>
      </Tooltip>

      <Modal opened={createOpen} onClose={() => setCreateOpen(false)} title={t('createNewList')}>
        <TextInput
          data-autofocus
          value={newListName}
          onChange={(e) => setNewListName(e.currentTarget.value)}
          placeholder={t('newShoppingListPlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              createNewList();
            }
          }}
        />
        <Group justify="flex-end" mt="md">
          <Button color="green" onClick={createNewList}>
            {t('create')}
          </Button>
        </Group>
      </Modal>

      <Modal opened={joinOpen} onClose={closeJoin} title={t('addSharedList')}>
        <Text size="sm" mb="sm">
          {t('addSharedListBody')}
        </Text>
        <TextInput
          data-autofocus
          value={joinLink}
          onChange={(e) => setJoinLink(e.currentTarget.value)}
          placeholder={t('addSharedListPlaceholder')}
          error={joinInvalid ? t('addSharedListInvalid') : undefined}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              joinSharedList();
            }
          }}
        />
        <Group justify="flex-end" gap="xs" mt="md">
          <Button variant="default" onClick={closeJoin}>
            {t('cancel')}
          </Button>
          <Button
            color="green"
            disabled={typeof parsedJoinLink === 'undefined'}
            onClick={joinSharedList}
          >
            {t('add')}
          </Button>
        </Group>
      </Modal>
    </Group>
  );
}

export default function ShoppingList() {
  const { listKey, listName } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const mobile = useMobile();
  const userInfo = getUserInfo();
  const authenticated = typeof userInfo !== 'undefined';

  document.title = t('shoppingList');

  const [online, setOnline] = useState(navigator.onLine);

  const defaultState: IShoppingListState = {
    lists: {},
    showChecked: true,
    active: userInfo?.username ?? '',
  };
  defaultState.lists[userInfo?.username ?? ''] = defaultShoppingList;

  const [state, setState] = usePersistentState<IShoppingListState>(
    defaultState,
    localStorageShoppingList,
  );

  const [itemsToBeAddedDialog, setItemsToBeAddedDialog] = useState<IShoppingItem[]>([]);

  const [synced, setSynced] = useState<SyncState>('initial-fetch');

  const [shoppingListSelectValue, setShoppingListSelectValue] = useState<string>();

  const [updateQueue, setUpdateQueue] = useState<
    {
      listKey: string;
      items: IShoppingItem[];
      method: 'DELETE' | 'POST' | 'PUT';
    }[]
  >([]);

  // fetch recipes to refresh the login information
  // TODO react19
  useEffect(() => {
    void recipesHandler.fetchData();
  }, []);

  const updateItems = useCallback(
    async (listKey: string, items: IShoppingItem[], method: 'DELETE' | 'POST' | 'PUT') => {
      if (online) {
        setSynced('uploading');
        await updateShoppingItem(listKey, items, method);
        setSynced('synced');
      } else {
        setUpdateQueue((queue) => queue.concat({ listKey, items, method }));
      }
    },
    [online],
  );

  // update list of shopping lists
  useEffect(() => {
    if (authenticated) {
      void (async () => {
        // migration !77:
        // - default shopping list is renamed to <userName>
        // - set version to 1
        // - add lists to user
        if (typeof state.version === 'undefined') {
          const name = userInfo.username;
          if (typeof name === 'string' && 'default' in state.lists) {
            console.log(
              `Found legacy shoppinglist with default key, migrating to username key "${name}".`,
            );
            for (const key in state.lists) {
              const id = key === 'default' ? name : key;
              await updateShoppingLists(id, state.lists[key].name ?? '', 'POST');
            }
            const defaultList = JSON.parse(
              JSON.stringify(state.lists.default),
            ) as ISingleShoppingList;
            setState((state) =>
              update(state, {
                lists: {
                  [name]: {
                    $set: defaultList,
                  },
                  $unset: ['default'],
                },
                active: {
                  $set: name,
                },
                version: {
                  $set: 1,
                },
              }),
            );
            notify({
              id: 'shoppingListMigration',
              message: t('migratedShoppingLists'),
              intent: 'primary',
            });
          } else {
            setState((state) => update(state, { version: { $set: 1 } }));
          }
        } else {
          const onlineLists = (await getShoppingLists()) ?? [];

          const newLists: Record<string, ISingleShoppingList> = {};
          onlineLists
            .filter((v) => !(v.id in state.lists))
            .forEach((v) => (newLists[v.id] = { items: [], name: v.name }));

          const oldLists = Object.keys(state.lists).filter(
            (v) => !onlineLists.map((v) => v.id).includes(v),
          );
          // The resulting list keys after merging in the server's lists and
          // dropping the ones no longer present.
          const resultingKeys = Object.keys(state.lists)
            .filter((k) => !oldLists.includes(k))
            .concat(Object.keys(newLists));
          // `active` must reference an existing list — otherwise the view crashes
          // reading `lists[active].items`/`.name`. Prefer the current list, then the
          // private (username) list, then any remaining list.
          let newActive = oldLists.includes(state.active) ? userInfo.username : state.active;
          if (!resultingKeys.includes(newActive)) {
            newActive = resultingKeys.includes(userInfo.username)
              ? userInfo.username
              : (resultingKeys[0] ?? userInfo.username);
          }
          // If the user has no lists at all, keep a local private list so there is
          // always a valid active list to render.
          const ensurePrivate = resultingKeys.length === 0;
          setState((state) =>
            update(state, {
              lists: {
                $merge: ensurePrivate
                  ? { ...newLists, [userInfo.username]: { items: [], name: undefined } }
                  : newLists,
                $unset: oldLists,
              },
              active: {
                $set: newActive,
              },
            }),
          );
        }
      })();
    }
  }, [state, setState]);

  // itemsToBeAdded
  useEffect(() => {
    // list key is set when not authenticated or when adding a new shopping list
    if (typeof listKey === 'undefined' && itemsToBeAdded.length > 0) {
      const items: IShoppingItem[] = itemsToBeAdded.map((text, i) => {
        return {
          text: text,
          checked: false,
          addedTime: dayjs().toJSON(),
          id: uuidv4(),
          position:
            i +
            state.lists[state.active].items
              .filter((v) => !v.checked)
              .reduce((p, v) => Math.max(p, v.position), 0) +
            1,
        };
      });
      itemsToBeAdded.splice(0, itemsToBeAdded.length);
      if (Object.keys(state.lists).length === 1) {
        void updateItems(state.active, items, 'POST');
      } else {
        setItemsToBeAddedDialog(items);
      }
    }
  }, [listKey, state, updateItems]);

  // online
  useEffect(() => {
    const handle = () => {
      setOnline(navigator.onLine);
      if (!navigator.onLine) {
        setSynced('offline');
      } else {
        setSynced('uploading');
      }
    };

    window.addEventListener('online', handle);
    window.addEventListener('offline', handle);
    return () => {
      window.removeEventListener('online', handle);
      window.removeEventListener('offline', handle);
    };
  }, [state.active]);

  // upload updated elements
  useEffect(() => {
    if (online && updateQueue.length > 0) {
      void (async () => {
        setSynced('uploading');
        const element = updateQueue[0];
        await updateShoppingItem(element.listKey, element.items, element.method);
        setUpdateQueue((queue) => {
          return queue.slice(1);
        });
      })();
    } else {
      setSynced('synced');
    }
  }, [online, updateQueue]);

  // sse
  useEffect(() => {
    if (online) {
      setSynced('initial-fetch');
      let eventSource: EventSource;
      let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
      // exponential backoff on reconnect (EventSource hides the HTTP status);
      // resets to instant on any received message
      let retryDelay = 0;

      const onMessage = (v: MessageEvent) => {
        retryDelay = 0;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const result = JSON.parse(v.data) as IShoppingItem[] | null;
        if (result) {
          setState((state) =>
            update(state, {
              lists: {
                [state.active]: {
                  items: {
                    $apply: (items: IShoppingItem[]) =>
                      result.concat(items.filter((v) => !isSynced(v))),
                  },
                },
              },
            }),
          );
        }
        setSynced('synced');
      };
      const onError = () => {
        eventSource.close();
        reconnectTimer = setTimeout(connect, retryDelay + Math.random() * 500);
        retryDelay = retryDelay === 0 ? 1000 : Math.min(retryDelay * 2, 30000);
      };
      const connect = () => {
        eventSource = new EventSource(getShoppingListUrl(state.active));
        eventSource.onmessage = onMessage;
        eventSource.onerror = onError;
      };

      connect();
      return () => {
        clearTimeout(reconnectTimer);
        eventSource.close();
      };
    } else {
      setSynced('offline');
    }
  }, [online, setState, state.active]);

  // opening shared list
  useEffect(() => {
    if (typeof listKey !== 'undefined') {
      if (authenticated) {
        const newState = update(state, {
          lists: {
            $merge: {
              [listKey]: {
                items: [],
                name: listName,
              },
            },
          },
          active: {
            $set: listKey,
          },
        });
        // set state doesn't work when navigating away
        void updateShoppingLists(listKey, listName ?? '', 'POST');
        localStorage.setItem(localStorageShoppingList, JSON.stringify(newState));
        void navigate('/shoppingList');
      } else if (state.active !== listKey) {
        setState({
          active: listKey,
          lists: {
            [listKey]: {
              items: [],
              name: listName,
            },
          },
          showChecked: true,
        });
      }
    }
  }, [authenticated, listKey, listName, navigate, setState, state]);

  const updateElement = (changedItem: IShoppingItem) => {
    const oldItem = state.lists[state.active].items.find((v) => v.id === changedItem.id);
    if (typeof oldItem === 'undefined') {
      throw new Error("didn't find the item");
    }
    let newPosition = changedItem.position;
    if (oldItem.checked && !changedItem.checked) {
      newPosition =
        state.lists[state.active].items
          .filter((v) => !v.checked)
          .reduce((p, v) => Math.max(p, v.position), 0) + 1;
    } else if (!oldItem.checked && changedItem.checked) {
      newPosition =
        state.lists[state.active].items
          .filter((v) => v.checked)
          .reduce((p, v) => Math.max(p, v.position), 0) + 1;
    }
    const newItem = update(changedItem, {
      position: { $set: newPosition },
    });
    setState(
      update(state, {
        lists: {
          [state.active]: {
            items: {
              $apply: (items: IShoppingItem[]) =>
                items.map((v) => (v.id === newItem.id ? newItem : v)),
            },
          },
        },
      }),
    );
    void updateItems(state.active, [newItem], 'PUT');
  };

  const deleteElement = (item: IShoppingItem) => {
    setState(
      update(state, {
        lists: {
          [state.active]: {
            items: {
              $apply: (items: IShoppingItem[]) => items.filter((v) => v.id !== item.id),
            },
          },
        },
      }),
    );
    void updateItems(state.active, [item], 'DELETE');
  };

  const removeAllItems = () => {
    void updateItems(state.active, state.lists[state.active].items, 'DELETE');
    setState((state) =>
      update(state, {
        lists: {
          [state.active]: {
            items: {
              $set: [],
            },
          },
        },
      }),
    );
  };

  const shareShoppingList = () => {
    if (state.active !== userInfo?.username) {
      void shareLink(getShoppingListShareLink(state.active, state.lists[state.active].name));
    }
  };

  const copySharedListLink = async () => {
    const link = getShoppingListShareLink(state.active, state.lists[state.active].name);
    try {
      await navigator.clipboard.writeText(link);
      notify({ message: t('linkCopied') });
    } catch {
      notify({ message: t('linkDidntCopied'), intent: 'warning' });
    }
  };

  const statusElement = (
    <Group gap={6} wrap="nowrap" className="shopping-list-status-element">
      {(synced === 'uploading' || synced === 'initial-fetch') && <Loader size={14} />}
      {synced === 'offline' && <IconCloudOff size={16} color="var(--mantine-color-red-6)" />}
      <Text size="sm" c={synced === 'offline' ? 'red' : 'dimmed'} visibleFrom="xs">
        {synced === 'synced' && t('uploaded')}
        {synced === 'uploading' && t('uploading')}
        {synced === 'initial-fetch' && t('syncing')}
        {synced === 'offline' && t('shoppingOffline')}
      </Text>
    </Group>
  );

  const items = state.lists[state.active].items;
  const unchecked = items.filter((v) => !v.checked).sort(byPosition);
  const checked = items.filter((v) => v.checked).sort(byPosition);
  const isPrivate = state.active === userInfo?.username;

  /** Takes the editor's lines and syncs what changed. */
  const setUnchecked = (next: IShoppingItem[]) => {
    const old = new Map(unchecked.filter(isSynced).map((v) => [v.id, v]));
    const positioned = next.map((v, i) => ({ ...v, position: i }));
    const kept = new Set(positioned.filter(isSynced).map((v) => v.id));
    const added = positioned.filter((v) => isSynced(v) && !old.has(v.id));
    const changed = positioned.filter((v) => {
      const o = old.get(v.id);
      return isSynced(v) && o && (o.text !== v.text || o.position !== v.position);
    });
    const removed = [...old.values()].filter((v) => !kept.has(v.id));
    setState((state) =>
      update(state, { lists: { [state.active]: { items: { $set: checked.concat(positioned) } } } }),
    );
    if (removed.length > 0) {
      void updateItems(state.active, removed, 'DELETE');
    }
    if (added.length > 0) {
      void updateItems(state.active, added, 'POST');
    }
    if (changed.length > 0) {
      void updateItems(state.active, changed, 'PUT');
    }
  };

  return (
    <>
      <Modal
        opened={itemsToBeAddedDialog.length > 0}
        title={t('selectShoppingList')}
        onClose={() => setItemsToBeAddedDialog([])}
      >
        <Radio.Group value={shoppingListSelectValue} onChange={setShoppingListSelectValue}>
          <Stack gap="sm">
            {Object.entries(state.lists).map(([key, value]) => (
              <Radio key={key} value={key} label={value.name ?? 'Private'} />
            ))}
          </Stack>
        </Radio.Group>
        <Group justify="flex-end" gap="xs" mt="md">
          <Button variant="default" onClick={() => setItemsToBeAddedDialog([])}>
            {t('cancel')}
          </Button>
          <Button
            color="green"
            disabled={typeof shoppingListSelectValue === 'undefined'}
            onClick={() => {
              const items = itemsToBeAddedDialog.slice();
              setItemsToBeAddedDialog([]);
              setState((state) => ({ ...state, active: shoppingListSelectValue ?? '' }));
              void updateItems(shoppingListSelectValue ?? '', items, 'POST');
            }}
          >
            {t('add')}
          </Button>
        </Group>
      </Modal>
      {mobile && (
        <ShellHeader>
          {statusElement}
          <ActionIcon
            variant="subtle"
            size="lg"
            aria-label={t('share')}
            disabled={isPrivate}
            onClick={shareShoppingList}
          >
            <IconShare size={22} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="orange"
            size="lg"
            aria-label={t('deleteAll')}
            onClick={removeAllItems}
          >
            <IconTrash size={22} />
          </ActionIcon>
        </ShellHeader>
      )}
      <div className="main-content">
        <Stack gap="md" className="shopping-list-wrapper">
          <Group justify="space-between" wrap="wrap" gap="sm">
            {authenticated ? (
              <ListSwitcher
                onItemSelect={(key, value) => {
                  if (!(key in state.lists)) {
                    void updateShoppingLists(key, value.name ?? '', 'POST');
                  }
                  setState((state) =>
                    update(state, { active: { $set: key }, lists: { $merge: { [key]: value } } }),
                  );
                }}
                onItemDelete={(key) =>
                  setState((state) => {
                    void updateShoppingLists(key, state.lists[key].name ?? '', 'DELETE');
                    return update(state, {
                      active: { $set: userInfo.username },
                      lists: { $unset: [key] },
                    });
                  })
                }
                parentState={state}
              />
            ) : (
              <Title order={2}>
                {t('shoppingListName', { name: state.lists[state.active].name })}
              </Title>
            )}
            {!mobile && (
              <Group gap="sm" className="edit-container">
                {statusElement}
                <Button.Group>
                  <Tooltip label={isPrivate ? t('shoppingListNoShare') : t('shoppingListShare')}>
                    <Button
                      leftSection={<IconShare size={16} />}
                      data-disabled={isPrivate || undefined}
                      onClick={isPrivate ? undefined : shareShoppingList}
                    >
                      {t('share')}
                    </Button>
                  </Tooltip>
                  <Button
                    color="orange"
                    leftSection={<IconTrash size={16} />}
                    onClick={removeAllItems}
                  >
                    {t('deleteAll')}
                  </Button>
                </Button.Group>
              </Group>
            )}
          </Group>
          {!authenticated && state.active !== '' && (
            <Alert
              color="blue"
              icon={<IconDeviceMobile size={20} />}
              className="shopping-list-app-hint"
            >
              <Text size="sm">{t('sharedListAppHint')}</Text>
              <Button
                mt="xs"
                size="xs"
                variant="default"
                leftSection={<IconCopy size={14} />}
                onClick={() => void copySharedListLink()}
              >
                {t('copyLink')}
              </Button>
            </Alert>
          )}
          <LineListEditor
            className="shopping-list"
            items={unchecked}
            onChange={setUnchecked}
            create={(text) => ({
              text,
              checked: false,
              addedTime: dayjs().toJSON(),
              id: uuidv4(),
              position: 0,
            })}
            addPlaceholder={t('addItem')}
            commitOnBlur
            renderPrefix={(item) => (
              <Checkbox
                size="sm"
                className="shopping-item-checkbox"
                aria-label={item.text}
                checked={false}
                disabled={!isSynced(item)}
                onChange={() => updateElement({ ...item, checked: true })}
              />
            )}
          />
          {checked.length > 0 && (
            <div className="checked-items">
              <Button
                variant="subtle"
                color="gray"
                leftSection={
                  state.showChecked ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />
                }
                onClick={() => setState((state) => ({ ...state, showChecked: !state.showChecked }))}
              >
                {t('checkedItems', { count: checked.length })}
              </Button>
              <Collapse expanded={state.showChecked}>
                {checked.map((item) => (
                  <Group
                    key={item.id}
                    gap={4}
                    wrap="nowrap"
                    className={`checked-item ${classes.checkedItem}`}
                  >
                    <div className={classes.handleSpace} />
                    <Checkbox
                      size="sm"
                      className="shopping-item-checkbox"
                      aria-label={item.text}
                      checked
                      onChange={() => updateElement({ ...item, checked: false })}
                    />
                    <Text c="dimmed" td="line-through" className={classes.checkedText}>
                      {item.text}
                    </Text>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="lg"
                      aria-label={t('removeLine')}
                      onClick={() => deleteElement(item)}
                    >
                      <IconX size={18} />
                    </ActionIcon>
                  </Group>
                ))}
              </Collapse>
            </div>
          )}
        </Stack>
      </div>
    </>
  );
}
