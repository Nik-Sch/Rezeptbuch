/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { registerRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

void self.skipWaiting();
clientsClaim();

registerRoute(
  ({ url }) => url.pathname.startsWith('/api/images'),
  new NetworkFirst({
    cacheName: 'image-cache',
    plugins: [
      {
        cacheKeyWillBeUsed: ({ request }) => {
          const url = new URL(request.url); // ignore the url parameters for images (size)
          return new Promise((resolve) => resolve(url.origin + url.pathname));
        },
      },
    ],
  }),
);

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

interface IRecipe {
  id: number;
  title: string;
  categoryId: number;
  ingredients: string;
  description: string;
  images: string[];
  date: string;
  userId: number;
}

// recipe pushes carry the bare recipe; other pushes have a type
type PushData = IRecipe | { type: string; title: string; body: string; url: string };

self.addEventListener('push', (event) => {
  console.log('[Service Worker] Push Received.');
  if (event.data === null) {
    console.log(`[Service Worker] Push had no data`);
    return;
  }
  console.log(`[Service Worker] Push had this data: "${event.data.text()}"`);
  const data = event.data.json() as PushData | null;
  const message = data && 'type' in data ? data : undefined;
  const recipe = message ? undefined : (data as IRecipe | null);

  const title = message?.title ?? 'A new recipe was added!';
  const options = {
    body: message?.body ?? recipe?.title ?? '',
    icon: `/android-chrome-512x512.png`,
    badge: `/mstile-144x144.png`,
    data,
    renotify: true, // vibrate again for a new notification
    tag: message?.type ?? 'new-recipe',
    vibrate: [250],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  console.log('[Service Worker] Notification click Received.');

  event.notification.close();
  const data = event.notification.data as PushData | null;
  const url = data && 'type' in data ? data.url : data?.id ? `/recipes/${data.id}` : `/`;

  // This looks to see if the current is already open and
  // focuses if it is
  event.waitUntil(
    self.clients
      .matchAll({
        type: 'window',
      })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url === url) return client.focus();
        }
        return self.clients.openWindow(url);
      }),
  );
});
