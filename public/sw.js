self.addEventListener('push', function(event) {
  let data = {};
  try { data = event.data ? event.data.json() || {} : {}; } catch { data = {}; }
  const title = data.title || 'Vaqen';
  const options = {
    body: data.body || 'Você tem uma nova atualização.',
    icon: '/vaqen-brand.png',
    badge: '/vaqen-favicon.png',
    tag: data.tag || undefined,
    data: { url: notificationDestination(data.url) },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

function notificationDestination(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(value)) return '/today';
  try {
    const url = new URL(value, self.location.origin);
    const path = decodeURIComponent(url.pathname);
    const roots = ['/today', '/work', '/dashboard', '/finance', '/reports', '/settings', '/companies'];
    return url.origin === self.location.origin && !/[%\\\u0000-\u0020\u007f]/.test(path) && !/%2f/i.test(url.pathname)
      && roots.some((root) => path === root || path.startsWith(root + '/')) ? url.pathname + url.search + url.hash : '/today';
  } catch { return '/today'; }
}

self.addEventListener('fetch', function(event) {
  if (event.request.mode !== 'navigate' || event.request.method !== 'GET') return;
  // Network-only: never put pages or account data in Cache Storage.
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vaqen — Sem conexão</title><style>body{margin:0;background:#0d0d15;color:#fff;font:1rem system-ui}main{max-width:28rem;margin:12vh auto;padding:1.25rem}p{line-height:1.6;color:#d6d6e0}a{display:inline-flex;align-items:center;min-height:44px;background:#6038ce;color:#fff;border-radius:.75rem;padding:0 1rem}a:focus-visible{outline:2px solid white;outline-offset:3px}</style><main><h1>Sem conexão</h1><p>Conecte-se à internet para continuar no Vaqen. Nenhuma alteração foi salva offline.</p><a href="">Tentar novamente</a></main></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  )));
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  const url = notificationDestination(event.notification.data?.url);
  event.waitUntil((async function() {
    const allClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if ('focus' in client) {
        client.navigate(url);
        return client.focus();
      }
    }
    if (clients.openWindow) return clients.openWindow(url);
  })());
});
