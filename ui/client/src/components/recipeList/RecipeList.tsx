import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import recipesHandler, { IRecipe, ICategory, getUserInfo, IUser } from '../../util/Network';
import {
  ActionIcon,
  Affix,
  Button,
  Divider,
  Input,
  Drawer,
  Indicator,
  Stack,
  Title,
  Tooltip,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { IconFilter, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { Link } from 'react-router-dom';
import { useMobile, useSessionState, useOnline } from '../helpers/CustomHooks';
import RecipeListItem from './RecipeListItem';
import { ShellHeader, ShellNavbar, useMenuOpened } from '../layout/ShellSlots';
import AskForNotifications from '../AskForNotifications';
import { isNotificationAvailable, registerSW } from '../../serviceWorkerRegistration';
import {
  sessionStorageFilteredCategories,
  sessionStorageSearchString,
  sessionStorageSearchInIngredients,
  sessionStorageSortingOrder,
  sessionStorageFilteredUsers,
  sessionStorageScrollPosition,
} from '../../util/StorageKeys';
import { notify } from '../../util/notify';
import i18n from '../../util/i18n';
import { searchRecipes } from '../../util/recipeSearch';
import { Counts, FilterSelect, ISort, SearchInput, SortControl } from './RecipeFilters';
import classes from './RecipeList.module.css';

function onServiceWorkerSuccess() {
  notify({ message: i18n.t('offline'), position: 'bottom-center', autoClose: 7500 });
}

function onServiceWorkerUpdate() {
  notify({
    message: (
      <Stack gap="xs" align="flex-start">
        {i18n.t('newVersion')}
        <Button size="compact-sm" variant="light" onClick={() => window.location.reload()}>
          {i18n.t('updateNow')}
        </Button>
      </Stack>
    ),
    intent: 'primary',
    position: 'bottom-center',
    autoClose: 10000,
  });
}

export default function RecipeList() {
  document.title = 'Unsere Rezepte';
  const [t] = useTranslation();
  const online = useOnline();

  registerSW({
    onUpdate: onServiceWorkerUpdate,
    onSuccess: onServiceWorkerSuccess,
  });

  const [recipes, setRecipes] = useState<IRecipe[]>([]);
  const [categories, setCategories] = useState<ICategory[]>([]);
  const [categoryCounts, setCategoryCounts] = useState<Counts>({});
  const [users, setUsers] = useState<IUser[]>([]);
  const [filteredCategories, setFilteredCategories] = useSessionState<ICategory[]>(
    [],
    sessionStorageFilteredCategories,
  );
  const [filteredUsers, setFilteredUsers] = useSessionState<IUser[]>(
    [],
    sessionStorageFilteredUsers,
  );
  const [userCounts, setUserCounts] = useState<Counts>({});
  const [searchString, setSearchString] = useSessionState<string>('', sessionStorageSearchString);
  const [searchInIngredients, setSearchInIngredients] = useSessionState<boolean>(
    true,
    sessionStorageSearchInIngredients,
  );
  const defaultSortOrder: { sortValue: ISort; desc: boolean } = {
    sortValue: { key: 'date', textKey: 'sortDate' },
    desc: false,
  };
  const [sortingOrder, setSortingOrder] = useSessionState<{ sortValue: ISort; desc: boolean }>(
    defaultSortOrder,
    sessionStorageSortingOrder,
  );
  const [recipesToShow, setRecipesToShow] = useState<IRecipe[]>([]);
  const [filterIsOpen, { open: openFilter, close: closeFilter }] = useDisclosure(false);
  const mobile = useMobile();
  const menuOpened = useMenuOpened();
  const status = getUserInfo();
  const hasWriteAccess = status?.write ?? false;

  // recipe change
  useEffect(() => {
    const handleRecipesChange = (recipes: IRecipe[], categories: ICategory[], users: IUser[]) => {
      setRecipes(recipes);
      setCategories(categories);
      setUsers(users);
    };
    return recipesHandler.subscribe(handleRecipesChange);
  }, []);

  // #27 (scroll to top on filter)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [filteredCategories, filteredUsers, searchString, searchInIngredients]);

  const [scrollPosition, setScrollPosition] = useSessionState(0, sessionStorageScrollPosition);
  useEffect(() => {
    const handleScroll = () => {
      const position = window.scrollY;
      setScrollPosition(position);
    };
    window.scrollTo(0, scrollPosition);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [recipesToShow]);

  // search and sort
  useEffect(() => {
    const sortRecipes = (r1?: IRecipe, r2?: IRecipe): number => {
      if (!r1 || !r2) {
        return 0;
      }
      let result = 0;
      switch (sortingOrder.sortValue.key) {
        case 'date':
          result = dayjs(r2.date).diff(dayjs(r1.date));
          break;
        case 'title':
          result = r1.title.toLowerCase().localeCompare(r2.title.toLowerCase());
          break;
        default:
          break;
      }
      return result * (sortingOrder.desc ? -1 : 1);
    };

    const timeout = window.setTimeout(
      () => {
        const categories = new Set(filteredCategories.map((category) => category.id));
        const users = new Set(filteredUsers.map((user) => user.id));
        const byCategory = (recipe: IRecipe) =>
          !categories.size || categories.has(recipe.category.id);
        const byUser = (recipe: IRecipe) => !users.size || users.has(recipe.user.id);
        const search = (items: IRecipe[]) =>
          searchRecipes(items, searchString, searchInIngredients);
        const visible = search(recipes.filter((recipe) => byCategory(recipe) && byUser(recipe)));

        // Each dropdown counts matches with only the other dropdown applied.
        const categoryCounts: Counts = {};
        for (const { category } of categories.size ? search(recipes.filter(byUser)) : visible) {
          categoryCounts[category.id] = (categoryCounts[category.id] ?? 0) + 1;
        }
        const userCounts: Counts = {};
        for (const { user } of users.size ? search(recipes.filter(byCategory)) : visible) {
          userCounts[user.id] = (userCounts[user.id] ?? 0) + 1;
        }
        setCategoryCounts(categoryCounts);
        setUserCounts(userCounts);
        setRecipesToShow(searchString.trim() ? visible : visible.sort(sortRecipes));
      },
      mobile ? 100 : 0,
    );
    return () => window.clearTimeout(timeout);
  }, [
    filteredCategories,
    filteredUsers,
    mobile,
    recipes,
    searchInIngredients,
    searchString,
    sortingOrder,
  ]);

  const canAdd = online && hasWriteAccess;
  const filterActive = filteredCategories.length > 0 || filteredUsers.length > 0;

  const search = (
    <SearchInput
      value={searchString}
      onChange={setSearchString}
      inIngredients={searchInIngredients}
      onInIngredientsChange={setSearchInIngredients}
    />
  );

  const sortAndFilter = (
    <>
      <Input.Wrapper label={t('filterLabel')} labelElement="div">
        <Stack gap="sm">
          <FilterSelect
            className="filter-users"
            placeholder={t('filterForUsers')}
            nothingFound={t('noUsersFound')}
            items={users}
            label={(user) => user.user}
            selected={filteredUsers}
            counts={userCounts}
            onChange={setFilteredUsers}
          />
          <FilterSelect
            className="filter-categories"
            placeholder={t('filterForCategories')}
            nothingFound={t('noCategoryFound')}
            items={categories}
            label={(category) => category.name}
            selected={filteredCategories}
            counts={categoryCounts}
            onChange={setFilteredCategories}
          />
        </Stack>
      </Input.Wrapper>
      <Divider />
      <SortControl
        value={sortingOrder.sortValue}
        desc={sortingOrder.desc}
        onChange={(sortValue, desc) => setSortingOrder({ sortValue, desc })}
      />
    </>
  );

  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const top = listRef.current ? listRef.current.getBoundingClientRect().top + window.scrollY : 0;
    setScrollMargin(top);
  });
  const virtualizer = useWindowVirtualizer({
    count: recipesToShow.length,
    estimateSize: () => (mobile ? 196 : 151),
    overscan: 5,
    scrollMargin,
    getItemKey: (index) => recipesToShow[index].id,
  });

  if (typeof sortingOrder.sortValue === 'undefined') {
    setSortingOrder(defaultSortOrder);
    return <></>;
  }

  return (
    <>
      {mobile ? (
        <ShellHeader>
          <Indicator disabled={!filterActive} size={8} offset={6}>
            <ActionIcon
              className="open-filter"
              variant="subtle"
              color={filterActive ? 'blue' : 'gray'}
              size="lg"
              aria-label={t('filter')}
              onClick={() => {
                window.scrollTo(0, 0);
                openFilter();
              }}
            >
              <IconFilter size={22} />
            </ActionIcon>
          </Indicator>
          {search}
        </ShellHeader>
      ) : (
        <ShellNavbar>
          <Stack gap="sm">
            {search}
            <Divider />
            {sortAndFilter}
            <Tooltip
              label={hasWriteAccess ? t('tooltipOffline') : t('tooltipNoWrite')}
              disabled={canAdd}
            >
              <Button
                component={Link}
                to="/recipes/new"
                className="add-recipe"
                fullWidth
                justify="flex-start"
                leftSection={<IconPlus size={18} />}
                data-disabled={!canAdd || undefined}
                onClick={(e) => {
                  if (!canAdd) e.preventDefault();
                }}
              >
                {t('newRecipe')}
              </Button>
            </Tooltip>
          </Stack>
        </ShellNavbar>
      )}
      <Drawer
        opened={mobile && filterIsOpen}
        onClose={closeFilter}
        position="bottom"
        styles={{ content: { height: 'auto', maxHeight: '90dvh' } }}
        title={t('filter')}
        className="filter-drawer"
      >
        <Stack gap="md" pb="md">
          {sortAndFilter}
          <Button color="green" size="md" onClick={closeFilter}>
            {t('ok')}
          </Button>
        </Stack>
      </Drawer>
      <div className="main-content">
        {isNotificationAvailable() && <AskForNotifications />}
        {recipes.length === 0 && recipesToShow.length === 0 && (
          <Title order={3} className={classes.empty}>
            {t('noRecipes')}
          </Title>
        )}
        {recipes.length > 0 && recipesToShow.length === 0 && (
          <Title order={3} className={classes.empty}>
            {t('noRecipesMatching')}
          </Title>
        )}
        <div ref={listRef} className={classes.list} style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((row) => (
            <div
              key={row.key}
              data-index={row.index}
              ref={virtualizer.measureElement}
              className={classes.row}
              style={{ transform: `translateY(${row.start - scrollMargin}px)` }}
            >
              <RecipeListItem recipe={recipesToShow[row.index]} />
            </div>
          ))}
        </div>
      </div>
      {mobile && canAdd && !filterIsOpen && !menuOpened && (
        <Affix position={{ bottom: 24, right: 24 }}>
          <ActionIcon
            component={Link}
            to="/recipes/new"
            className="fab-add"
            color="green"
            size={60}
            radius="xl"
            aria-label={t('newRecipe')}
            style={{ boxShadow: 'var(--mantine-shadow-lg)' }}
          >
            <IconPlus size={36} />
          </ActionIcon>
        </Affix>
      )}
    </>
  );
}
