// Reliquats Fleux — service worker pour la lecture hors connexion.
// Stratégie : réseau d'abord pour la page (les mises à jour arrivent),
// copie locale en secours sans réseau ; cache d'abord pour les scripts
// Firebase et les images, qui ne changent pas.
// Changer VERSION à chaque évolution du service worker pour purger
// les anciens caches.
const VERSION = 'reliquats-v1-2026-12-23';
const CACHE_SHELL = VERSION + '-shell';
const CACHE_RUNTIME = VERSION + '-runtime';

const RESSOURCES_SHELL = [
  './',
  './index.html',
  './manifest.json',
  'https://www.gstatic.com/firebasejs/9.22.1/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/9.22.1/firebase-database-compat.js',
  'https://www.gstatic.com/firebasejs/9.22.1/firebase-auth-compat.js',
  'https://i49.servimg.com/u/f49/11/31/89/70/img_2010.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_SHELL);
    // Une ressource qui échoue ne doit pas empêcher les autres.
    await Promise.allSettled(RESSOURCES_SHELL.map(async (url) => {
      const requete = url.startsWith('http')
        ? new Request(url, { mode: 'no-cors' })
        : new Request(url);
      const reponse = await fetch(requete);
      if (reponse && (reponse.ok || reponse.type === 'opaque')) {
        await cache.put(url, reponse);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const noms = await caches.keys();
    await Promise.all(noms
      .filter((nom) => nom !== CACHE_SHELL && nom !== CACHE_RUNTIME)
      .map((nom) => caches.delete(nom)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const requete = event.request;
  if (requete.method !== 'GET') return;

  const url = new URL(requete.url);

  // Navigation : réseau d'abord (version fraîche), sinon la copie locale.
  if (requete.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const reponse = await fetch(requete);
        const cache = await caches.open(CACHE_SHELL);
        cache.put('./index.html', reponse.clone());
        return reponse;
      } catch (e) {
        const cache = await caches.open(CACHE_SHELL);
        return (await cache.match('./index.html'))
          || (await cache.match('./'))
          || Response.error();
      }
    })());
    return;
  }

  // Scripts Firebase, logo et photos fleux.com : cache d'abord,
  // remplissage au premier passage en ligne.
  const estRessourceCachee =
    url.hostname === 'www.gstatic.com' ||
    url.hostname === 'i49.servimg.com' ||
    url.hostname === 'cdn.shopify.com';
  if (estRessourceCachee) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_RUNTIME);
      const enCache = await cache.match(requete, { ignoreSearch: false });
      if (enCache) return enCache;
      const reponse = await fetch(requete);
      if (reponse && (reponse.ok || reponse.type === 'opaque')) {
        cache.put(requete, reponse.clone());
      }
      return reponse;
    })());
    return;
  }

  // Fichiers de l'appli (même origine) : copie locale servie tout de
  // suite, rafraîchie en arrière-plan quand le réseau répond.
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_SHELL);
      const enCache = await cache.match(requete, { ignoreSearch: true });
      const reseau = fetch(requete).then((reponse) => {
        if (reponse && reponse.ok) cache.put(requete, reponse.clone());
        return reponse;
      }).catch(() => null);
      return enCache || (await reseau) || Response.error();
    })());
  }
  // Le reste (Firebase Database/Auth, etc.) passe directement au réseau.
});
