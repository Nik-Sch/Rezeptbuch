import dayjs from 'dayjs';
import { Base64 } from 'js-base64';
import { set, get, del } from 'idb-keyval';
import axios, { AxiosProgressEvent, AxiosResponse } from 'axios';
import {
  localStorageUserInfo,
  localStorageUserChecksum,
  localStorageRecipeChecksum,
  localStorageCommentChecksum,
  localStorageCategoryChecksum,
} from './StorageKeys';
import { IShoppingItem } from '../components/ShoppingList';

const RECIPE_CACHE = 'recipes';
const CATEGORY_CACHE = 'categories';
const USER_CACHE = 'users';
const COMMENT_CACHE = 'DBchecksum';

export const emptyRecipe: IRecipe & IRecipeWithIngredientId = {
  title: '',
  category: {
    name: '',
    id: -1,
  },
  ingredients: [],
  description: '',
  date: '',
  id: -1,
  images: [],
  user: {
    id: -1,
    readOnly: true,
    user: '',
  },
  comments: [],
};
export interface ICategory {
  id: number;
  name: string;
}

export interface IComment {
  id: number;
  text: string;
  user: IUser;
  date: string;
  editedDate?: string;
}

export interface IApiComment {
  id: number;
  text: string;
  userId: number;
  recipeId: number;
  date: string;
  editedDate?: string;
}

export interface IRecipe {
  title: string;
  category: ICategory;
  ingredients: string[];
  description: string;
  /** image names, the first is the main image */
  images: string[];
  date: string;
  id: number;
  user: IUser;
  comments: IComment[];
}
interface IIngredient {
  ingredient: string;
  id: string;
}
export interface IRecipeWithIngredientId {
  title: string;
  category: ICategory;
  ingredients: IIngredient[];
  description: string;
  /** image names, the first is the main image */
  images: string[];
  date: string;
  id: number;
  user: IUser;
  comments: IComment[];
}

interface IApiRecipe {
  title: string;
  categoryId: number;
  ingredients: string;
  description: string;
  /** image names, the first is the main image */
  images: string[];
  date: string;
  id: number;
  userId: number;
}

interface IApiCategory {
  id: number;
  name: string;
  userId: number;
}

export interface IUser {
  id: number;
  user: string;
  readOnly: boolean;
}

/** Recipes cached or shared before multiple images had a single `image` name. */
export function normalizeImages(recipe: { images?: string[]; image?: string }): string[] {
  return recipe.images ?? (recipe.image ? [recipe.image] : []);
}

function mapRecipeToAPI(recipe: IRecipe): IApiRecipe {
  return {
    title: recipe.title,
    categoryId: recipe.category.id,
    ingredients: recipe.ingredients.reduce((previous, current, index) => {
      if (index === 0) {
        return current;
      }
      if (current.trim() === '') {
        return previous;
      }
      return `${previous}\n${current}`;
    }, ''),
    description: recipe.description,
    images: recipe.images,
    date: recipe.date,
    id: recipe.id,
    userId: recipe.user.id,
  };
}

function apiToRecipe(
  r: IApiRecipe,
  categories: ICategory[],
  users: IUser[],
  comments: IApiComment[],
): IRecipe {
  const category = categories.find((c) => c.id === r.categoryId);
  const user = users.find((u) => u.id === r.userId);
  const recipeComments = comments
    .filter((c) => c.recipeId === r.id)
    .map((c) => apiToComment(c, users));

  return {
    title: r.title,
    category: {
      name: category?.name ?? '',
      id: category?.id ?? -1,
    },
    ingredients: r.ingredients
      .replace(/^\s*-\s+/gm, '')
      .replace(/\r/, '')
      .split('\n')
      .filter((v) => v.trim().length > 0),
    description: r.description,
    images: r.images,
    date: dayjs(r.date).toString(),
    id: r.id,
    user: {
      id: user?.id ?? -1,
      readOnly: user?.readOnly ?? true,
      user: user?.user ?? '',
    },
    comments: recipeComments,
  };
}

function reloadComments(r: IRecipe, users: IUser[], comments: IApiComment[]): IRecipe {
  const recipeComments = comments
    .filter((c) => c.recipeId === r.id)
    .map((c) => apiToComment(c, users));
  return { ...r, comments: recipeComments };
}

function apiToCategories(categories: IApiCategory[]): ICategory[] {
  return categories.map((c) => {
    return { id: c.id, name: c.name };
  });
}

function apiToComment(comment: IApiComment, users: IUser[]): IComment {
  const user = users.find((u) => u.id === comment.userId);
  return {
    text: comment.text,
    user: {
      id: user?.id ?? -1,
      readOnly: user?.readOnly ?? true,
      user: user?.user ?? '',
    },
    id: comment.id,
    date: comment.date,
    editedDate: comment.editedDate,
  };
}

export function getHeaders(): Headers {
  const headers = new Headers();
  return headers;
}

export interface ICropArea {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
}

export interface IUploadCallbacks {
  onUploadProgress: (event: AxiosProgressEvent) => void;
  onSuccess: (response: AxiosResponse) => void;
  onFailure: (reason: unknown) => void;
}

type ICallBack = (
  recipes: IRecipe[],
  categories: ICategory[],
  users: IUser[],
  loggedIn: boolean,
) => void;
class Recipes {
  private recipeCache: IRecipe[] = [];
  private categoryCache: ICategory[] = [];
  private commentCache: IApiComment[] = [];
  private userCache: IUser[] = [];

  private callbacks: ICallBack[] = [];

  constructor() {
    void get<IRecipe[]>(RECIPE_CACHE).then(async (result) => {
      if (!result) {
        return;
      }
      for (const recipe of result) {
        if (!recipe.comments) {
          recipe.comments = [];
        }
        recipe.images = normalizeImages(recipe);
      }
      this.recipeCache = result;
      this.categoryCache = (await get<ICategory[]>(CATEGORY_CACHE)) ?? [];
      this.userCache = (await get<IUser[]>(USER_CACHE)) ?? [];
      this.notify();
      void this.fetchData();
    });
  }

  public subscribe(callback: ICallBack) {
    this.callbacks.push(callback);
    callback(this.recipeCache, this.categoryCache, this.userCache, typeof userInfo !== 'undefined');
    void this.fetchData();
    return () => {
      recipesHandler.unsubscribe(callback);
    };
  }

  public unsubscribe(cb: ICallBack) {
    this.callbacks.splice(
      this.callbacks.findIndex((a) => a === cb),
      1,
    );
  }

  public getRecipeOnce(id: number) {
    console.log(this.recipeCache.filter((r) => r.ingredients.length === 0));
    return this.recipeCache.find((r) => r.id === id);
  }

  public uploadImage(image: File, callbacks: IUploadCallbacks) {
    const form = new FormData();
    form.append('image', image);
    axios
      .post('/api/images', form, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        onUploadProgress: callbacks.onUploadProgress,
      })
      .then(callbacks.onSuccess)
      .catch((r) => callbacks.onFailure(r));
  }

  public async deleteComment(comment: IComment): Promise<boolean> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const result = await fetch(`/api/comments/${comment.id}`, {
      method: 'DELETE',
      headers,
    });
    await this.fetchData();
    return result.status === 204;
  }

  public async updateComment(comment: IComment): Promise<boolean> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const body = { text: comment.text };
    const result = await fetch(`/api/comments/${comment.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });
    await this.fetchData();
    return result.status === 200;
  }
  public async addComment(comment: string, recipeId: number): Promise<boolean> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const body = { text: comment, recipeId: recipeId };
    const result = await fetch(`/api/comments`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    await this.fetchData();
    return result.status === 200;
  }

  /** Stores a cropped copy; area is in fractions of the image rotated clockwise by rotation degrees. */
  public async cropImage(image: string, area: ICropArea): Promise<string | undefined> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const result = await fetch(`/api/images/${image}/crop`, {
      method: 'POST',
      headers,
      body: JSON.stringify(area),
    });
    if (result.status !== 201) {
      return undefined;
    }
    return ((await result.json()) as { name: string }).name;
  }

  public async deleteImage(image: string): Promise<boolean> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const result = await fetch(`/api/images/${image}`, {
      method: 'DELETE',
      headers,
    });
    return result.status === 204;
  }

  public async addCategory(name: string): Promise<ICategory | undefined> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const body = { name };
    const result = await fetch(`/api/categories`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (result.status !== 200) {
      return undefined;
    }
    await this.fetchData();
    return { id: ((await result.json()) as { id: number }).id, name };
  }

  public async addRecipe(recipe: IRecipe): Promise<number | undefined> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const body = mapRecipeToAPI(recipe);
    const result = await fetch(`/api/recipes`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (result.status !== 200) {
      return undefined;
    }
    await this.fetchData();
    return ((await result.json()) as { id: number }).id;
  }

  public async appendImages(recipeId: number, images: string[]): Promise<number> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const result = await fetch(`/api/recipes/${recipeId}/images`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ images }),
    });
    if (result.ok || result.status === 409) {
      await this.fetchData();
    }
    return result.status;
  }

  public async updateRecipe(recipe: IRecipe): Promise<boolean> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const body = { ...mapRecipeToAPI(recipe), date: undefined, id: undefined };
    const result = await fetch(`/api/recipes/${recipe.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });
    await this.fetchData();
    return result.status === 200;
  }

  public async deleteRecipe(recipe: IRecipe | IRecipeWithIngredientId): Promise<boolean> {
    const headers = getHeaders();
    headers.append('Content-Type', 'application/json');
    const result = await fetch(`/api/recipes/${recipe.id}`, {
      method: 'DELETE',
      headers,
    });
    await this.fetchData();
    return result.status === 204;
  }

  private notify() {
    // console.debug('notifying', this.callbacks);
    for (const callback of this.callbacks) {
      callback(
        this.recipeCache,
        this.categoryCache,
        this.userCache,
        typeof userInfo !== 'undefined',
      );
    }
  }

  async fetchData() {
    try {
      // fetch users, categories, comments and finally recipes
      let reloadCommentsAfterFetching = false;

      if (this.userCache.length === 0) {
        this.userCache = (await get<IUser[]>(USER_CACHE)) ?? [];
      }
      let url = '/api/users';
      // the checksum only helps if the cached data survived (browsers may evict IndexedDB)
      let checksum = localStorage.getItem(localStorageUserChecksum);
      if (checksum && this.userCache.length > 0) {
        url += `?checksum=${checksum}`;
      }
      let result = await fetch(url);
      if (result.status === 204) {
        // unchanged: keep the cache
      } else if (result.status !== 200) {
        await fetchUserInfo();
        return;
      } else {
        reloadCommentsAfterFetching = true;
        const resultJson = (await result.json()) as {
          users: IUser[];
          checksum: number;
        };
        this.userCache = resultJson.users;
        await set(USER_CACHE, this.userCache);
        localStorage.setItem(localStorageUserChecksum, JSON.stringify(resultJson.checksum));
      }

      if (this.categoryCache.length === 0) {
        this.categoryCache = (await get<ICategory[]>(CATEGORY_CACHE)) ?? [];
      }
      url = '/api/categories';
      // the checksum only helps if the cached data survived (browsers may evict IndexedDB)
      checksum = localStorage.getItem(localStorageCategoryChecksum);
      if (checksum && this.categoryCache.length > 0) {
        url += `?checksum=${checksum}`;
      }
      result = await fetch(url);
      if (result.status === 204) {
        // unchanged: keep the cache
      } else if (result.status !== 200) {
        await fetchUserInfo();
        return;
      } else {
        reloadCommentsAfterFetching = true;
        const resultJson = (await result.json()) as {
          categories: IApiCategory[];
          checksum: number;
        };
        this.categoryCache = apiToCategories(resultJson.categories);
        await set(CATEGORY_CACHE, this.categoryCache);
        localStorage.setItem(localStorageCategoryChecksum, JSON.stringify(resultJson.checksum));
      }

      if (this.commentCache.length === 0) {
        this.commentCache = (await get<IApiComment[]>(COMMENT_CACHE)) ?? [];
      }
      url = '/api/comments';
      // the checksum only helps if the cached data survived (browsers may evict IndexedDB)
      checksum = localStorage.getItem(localStorageCommentChecksum);
      if (checksum && this.commentCache.length > 0) {
        url += `?checksum=${checksum}`;
      }
      result = await fetch(url);
      if (result.status === 204) {
        // unchanged: keep the cache
      } else if (result.status !== 200) {
        await fetchUserInfo();
        return;
      } else {
        reloadCommentsAfterFetching = true;
        const resultJson = (await result.json()) as {
          comments: IApiComment[];
          checksum: number;
        };
        this.commentCache = resultJson.comments;
        await set(COMMENT_CACHE, this.commentCache);
        localStorage.setItem(localStorageCommentChecksum, JSON.stringify(resultJson.checksum));
      }

      if (this.recipeCache.length === 0) {
        this.recipeCache = (await get<IRecipe[]>(RECIPE_CACHE)) ?? [];
      }
      url = '/api/recipes';
      // the checksum only helps if the cached data survived (browsers may evict IndexedDB)
      checksum = localStorage.getItem(localStorageRecipeChecksum);
      if (checksum && this.recipeCache.length > 0) {
        url += `?checksum=${checksum}`;
      }
      result = await fetch(url);
      if (result.status === 204) {
        // unchanged: keep the cache
      } else if (result.status !== 200) {
        await fetchUserInfo();
        return;
      } else {
        reloadCommentsAfterFetching = false; // no need to reload comments because we do it here, anyways
        const resultJson = (await result.json()) as {
          recipes: IApiRecipe[];
          checksum: number;
        };
        this.recipeCache = resultJson.recipes.map((r) =>
          apiToRecipe(r, this.categoryCache, this.userCache, this.commentCache),
        );
        await set(RECIPE_CACHE, this.recipeCache);
        localStorage.setItem(localStorageRecipeChecksum, JSON.stringify(resultJson.checksum));
      }

      if (reloadCommentsAfterFetching) {
        this.recipeCache = this.recipeCache.map((r) =>
          reloadComments(r, this.userCache, this.commentCache),
        );
        await set(RECIPE_CACHE, this.recipeCache);
      }
    } catch (e) {
      console.error('failed to fetch, offline', e);
    } finally {
      this.notify();
    }
  }
}

const recipesHandler = new Recipes();
export default recipesHandler;

export async function fetchUniqueRecipe(
  uuid: string,
): Promise<IRecipe | IRecipeWithIngredientId | undefined> {
  const result = await fetch(`/api/uniqueRecipes/${uuid}`);
  if (result.status === 200) {
    const recipe = (await result.json()) as IRecipe;
    return { ...recipe, images: normalizeImages(recipe) };
  } else {
    return undefined;
  }
}

export async function getUniqueRecipeLink(
  recipe: IRecipe | IRecipeWithIngredientId,
): Promise<string | undefined> {
  const headers = getHeaders();
  headers.append('Content-Type', 'application/json');
  const result = await fetch(`/api/uniqueRecipes`, {
    method: 'POST',
    headers,
    body: JSON.stringify(recipe),
  });
  if (result.status === 200) {
    const response = (await result.json()) as { createdId: number };
    return `${document.location.origin}/uniqueRecipes/${response.createdId}`;
  } else {
    return undefined;
  }
}

export interface IStatus {
  username: string;
  write: boolean;
  admin?: boolean;
}

let userInfo: IStatus | undefined = undefined;

export function getUserInfo(): IStatus | undefined {
  if (typeof userInfo === 'undefined') {
    const item = localStorage.getItem(localStorageUserInfo);
    if (typeof item === 'string') {
      userInfo = JSON.parse(item) as IStatus;
    }
  }
  return userInfo;
}

export async function fetchUserInfo(): Promise<IStatus | undefined> {
  const result = await fetch('/api/status');
  if (result.status === 200) {
    userInfo = (await result.json()) as IStatus;
    localStorage.setItem(localStorageUserInfo, JSON.stringify(userInfo));
  } else if (result.status === 401) {
    await clearLoginData();
  } else {
    localStorage.removeItem(localStorageUserInfo);
    return undefined;
  }
}

export async function loginToRecipes(user: string, password: string) {
  const headers = getHeaders();
  headers.append('Authorization', 'Basic ' + Base64.encode(`${user}:${password}`));
  const result = await fetch(`/api/login`, { headers });
  localStorage.clear();
  if (result.status === 200) {
    await fetchUserInfo();
    await recipesHandler.fetchData();
    return true;
  } else {
    return false;
  }
}

export async function createAccount(user: string, password: string): Promise<boolean | string> {
  const headers = getHeaders();
  headers.append('Content-Type', 'application/json');
  const result = await fetch('/api/users', {
    method: 'POST',
    body: JSON.stringify({ username: user, password }),
    headers,
  });
  localStorage.clear();

  if (result.ok) {
    return true;
  }
  try {
    return ((await result.json()) as { message: string }).message;
  } catch {
    return false;
  }
}

async function clearLoginData() {
  userInfo = undefined;
  localStorage.clear();
  await del(RECIPE_CACHE);
  await del(CATEGORY_CACHE);
}

export async function logout() {
  const result = await fetch(`/api/logout`);
  if (result.status === 200) {
    await clearLoginData();
  }
}

export function getShoppingListUrl(listKey: string) {
  return `/api/shoppingLists/${listKey}`;
}

export async function updateShoppingItem(
  listKey: string,
  items: IShoppingItem[],
  method: 'DELETE' | 'POST' | 'PUT',
) {
  const headers = getHeaders();
  headers.append('Content-Type', 'application/json');
  const url = getShoppingListUrl(listKey);
  const result = await fetch(url, {
    method: method,
    body: JSON.stringify(items),
    headers,
  });
  return result.status === 200;
}

export async function updateShoppingLists(
  listKey: string,
  name: string,
  method: 'POST' | 'DELETE',
) {
  const headers = getHeaders();
  headers.append('Content-Type', 'application/json');
  const url = '/api/shoppingLists';
  const result = await fetch(url, {
    method: method,
    body: JSON.stringify({ id: listKey, name }),
    headers,
  });
  return result.status === 200;
}

export async function getShoppingLists(): Promise<{ id: string; name: string }[] | undefined> {
  const result = await fetch('/api/shoppingLists');
  if (result.ok) {
    return (await result.json()) as { id: string; name: string }[];
  }
  return undefined;
}

export interface IAdminUser {
  id: number;
  user: string;
  groupId: number;
  readOnly: boolean;
  isAdmin: boolean;
  createdAt: number | null;
  lastSeen: number | null;
  recipeCount: number;
  commentCount: number;
  categoryCount: number;
}

export interface IAdminGroup {
  id: number;
  name: string;
  userCount: number;
  recipeCount: number;
}

export interface IAdminStats {
  visits: Record<string, Record<string, number>>;
  activeUsers: Record<string, number>;
  recipes: Record<string, number>;
}

export interface IAdminShoppingList {
  id: string;
  itemCount: number;
  lastUpdated: number | null;
  subscribers: { user: string; name: string }[];
}

export interface IAdminUniqueRecipe {
  id: string;
  title: string | null;
  expiresIn: number;
}

export async function adminGet<T>(path: string): Promise<T | undefined> {
  const result = await fetch(`/api/admin/${path}`);
  return result.ok ? ((await result.json()) as T) : undefined;
}

export async function adminSend(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<boolean> {
  const headers = getHeaders();
  headers.append('Content-Type', 'application/json');
  const result = await fetch(`/api/admin/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return result.ok;
}

export interface IAdminFeedback {
  id: number;
  user: string;
  message: string;
  path: string;
  version: string;
  createdAt: number;
}

export async function sendFeedback(message: string): Promise<boolean> {
  const headers = getHeaders();
  headers.append('Content-Type', 'application/json');
  const result = await fetch('/api/feedback', {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, path: window.location.pathname, version: __APP_VERSION__ }),
  });
  return result.ok;
}
