import React, { lazy, Suspense, useEffect, useState } from 'react';
import './App.scss';
import {
  Route,
  createBrowserRouter,
  Navigate,
  useLocation,
  createRoutesFromElements,
  RouterProvider,
} from 'react-router-dom';
import { BlueprintProvider, Classes } from '@blueprintjs/core';
import { Loader, Text, Title, useComputedColorScheme } from '@mantine/core';
import recipesHandler, {
  fetchUserInfo,
  getUserInfo,
  ICategory,
  IRecipe,
  IUser,
} from './util/Network';
import { useMobile } from './components/helpers/CustomHooks';
import { useTranslation } from 'react-i18next';
import { Helmet } from 'react-helmet-async';
import { notify } from './util/notify';
import { reportVisit } from './util/analytics';
import AppLayout from './components/layout/AppLayout';

const RecipeList = lazy(() => import('./components/recipeList/RecipeList'));
const Recipe = lazy(() => import('./components/recipe/Recipe'));
const UniqueRecipe = lazy(() => import('./components/recipe/UniqueRecipe'));
const ShoppingList = lazy(() => import('./components/ShoppingList'));
const LoginPage = lazy(() => import('./components/LoginPage'));
const Admin = lazy(() => import('./components/admin/Admin'));

function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="main-content">
      <Title order={1}>{t('404Header')}</Title>
      <Text size="lg" mt="sm">
        {t('404Text')}
      </Text>
    </div>
  );
}

const fallback = (
  <div className="main-content">
    <Loader />
  </div>
);

function App() {
  const [t] = useTranslation();

  const darkTheme = useComputedColorScheme('light') === 'dark';
  // Blueprint components follow the body class until they are all migrated
  useEffect(() => {
    document.body.classList.toggle(Classes.DARK, darkTheme);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', darkTheme ? '#242424' : '#ffffff');
  }, [darkTheme]);

  const [authenticated, setAuthenticated] = useState(typeof getUserInfo() !== 'undefined');
  useEffect(() => {
    const handleRecipesChange = (
      _recipes: IRecipe[],
      _categories: ICategory[],
      _users: IUser[],
      loggedIn: boolean,
    ) => {
      if (authenticated && !loggedIn) {
        notify({ message: t('loggedOut'), intent: 'danger' });
      }
      setAuthenticated(loggedIn);
    };
    return recipesHandler.subscribe(handleRecipesChange);
  }, [authenticated, t]);
  const mobile = useMobile();
  useEffect(() => {
    if (authenticated) reportVisit(mobile);
  }, [authenticated, mobile]);
  // refresh the cached write/admin flags once per load
  useEffect(() => {
    if (authenticated) void fetchUserInfo();
  }, [authenticated]);

  const routes = [
    { path: '/', Component: RecipeList, priv: true },
    { path: '/recipes/:id', Component: Recipe, priv: true },
    { path: '/shoppingList', Component: ShoppingList, priv: true },
    { path: '/admin', Component: Admin, priv: true },
    { path: '/shoppingLists/:listKey/:listName', Component: ShoppingList, priv: false },
    { path: '/uniqueRecipes/:id', Component: UniqueRecipe, priv: false },
  ];

  const router = createBrowserRouter(
    createRoutesFromElements(
      <>
        <Route
          path="/login"
          element={
            <Suspense fallback={null}>
              <LoginPage setAuthenticated={(success) => setAuthenticated(success)} />
            </Suspense>
          }
        />
        <Route element={<AppLayout fallback={fallback} />}>
          {routes.map(({ path, Component, priv }) => (
            <Route
              key={path}
              path={path}
              element={
                priv ? (
                  <RequireAuth authenticated={authenticated}>
                    <Component />
                  </RequireAuth>
                ) : (
                  <Component />
                )
              }
            />
          ))}
          <Route path="*" element={<NotFound />} />
        </Route>
      </>,
    ),
  );

  return (
    <div className={mobile ? 'mobile' : ''}>
      <Helmet>
        <meta name="color-scheme" content={darkTheme ? 'dark' : 'light'} />
      </Helmet>
      <BlueprintProvider>
        <RouterProvider router={router} />
      </BlueprintProvider>
    </div>
  );
}

function RequireAuth({
  authenticated,
  children,
}: {
  authenticated: boolean;
  children: React.JSX.Element;
}) {
  const location = useLocation();

  if (!authenticated) {
    // back to the requested page after login
    return <Navigate to="/login" state={{ from: location }} replace={true} />;
  }

  return children;
}

export default App;
