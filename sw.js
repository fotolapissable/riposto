// Service worker di Riposto: prima la rete (versione sempre aggiornata), la copia salvata solo senza connessione.
const CACHE = 'riposto-v11';
const TILES = 'riposto-tiles-v3';
const MAX_TILES = 800;
const PAGE = './index.html';
const LOCAL = [PAGE, './manifest.json', './favicon.ico', './favicon.svg', './apple-touch-icon.png', './icon-192.png', './icon-512.png'];
const LEAFLET = [
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'
];
const LIB_HOSTS = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){
      return c.addAll(LOCAL.map(function(u){ return new Request(u, {cache:'reload'}); }).concat(LEAFLET));
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.filter(function(k){ return k !== CACHE && k !== TILES; }).map(function(k){ return caches.delete(k); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

function save(name, key, resp){
  const copy = resp.clone();
  return caches.open(name).then(function(c){ return c.put(key, copy); }).catch(function(){});
}

// Pagina: rete, con la copia salvata se manca la connessione o la rete non risponde entro 5 secondi
function page(e){
  const net = fetch(e.request.url, {cache:'no-cache', credentials:'same-origin'}).then(function(r){
    if(r.ok) e.waitUntil(save(CACHE, PAGE, r));
    return r;
  });
  const cached = function(){ return caches.match(PAGE); };
  const slow = new Promise(function(ok){ setTimeout(function(){ cached().then(function(r){ if(r) ok(r); }); }, 5000); });
  return Promise.race([net.catch(function(err){
    return cached().then(function(r){ if(r) return r; throw err; });
  }), slow]);
}

// Librerie e caratteri: versioni fisse, prima la copia salvata
function lib(e){
  return caches.match(e.request.url).then(function(hit){
    return hit || fetch(e.request.url).then(function(r){
      if(r.ok) e.waitUntil(save(CACHE, e.request.url, r));
      return r;
    });
  });
}

function trimTiles(){
  return caches.open(TILES).then(function(c){
    return c.keys().then(function(k){
      return Promise.all(k.slice(0, Math.max(0, k.length - MAX_TILES)).map(function(x){ return c.delete(x); }));
    });
  });
}

// Mappa: rete, altrimenti i riquadri gia' visti (stessa chiave per i sottodomini a/b/c/d)
function tile(e, m){
  const key = 'https://tile-cache.riposto/carto/' + m[1] + '/' + m[2] + '/' + m[3] + '.png';
  return fetch(e.request.url).then(function(r){
    if(r.ok) e.waitUntil(save(TILES, key, r).then(function(){ if(Math.random() < 0.05) return trimTiles(); }));
    return r;
  }).catch(function(err){
    return caches.match(key).then(function(hit){ if(hit) return hit; throw err; });
  });
}

// Altri file dell'app: rete, poi copia salvata
function local(e){
  return fetch(e.request).then(function(r){
    if(r.ok) e.waitUntil(save(CACHE, e.request, r));
    return r;
  }).catch(function(err){
    return caches.match(e.request).then(function(hit){ if(hit) return hit; throw err; });
  });
}

self.addEventListener('fetch', function(e){
  if(e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if(url.origin === self.location.origin){
    const isPage = e.request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html');
    e.respondWith(isPage ? page(e) : local(e));
    return;
  }
  if(LIB_HOSTS.indexOf(url.hostname) !== -1){ e.respondWith(lib(e)); return; }
  const m = url.hostname.endsWith('basemaps.cartocdn.com') && url.pathname.match(/^\/rastertiles\/voyager\/(\d+)\/(\d+)\/(\d+)(?:@2x)?\.png$/);
  if(m) e.respondWith(tile(e, m));
  // Meteo, statistiche e altro: sempre dalla rete
});
