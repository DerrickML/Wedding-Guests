'use client';
import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
export function PwaRegistration() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;
    const cacheAssets = () => {
      const urls = performance.getEntriesByType('resource').map(entry => entry.name).filter(url => url.startsWith(`${location.origin}/_next/static/`));
      navigator.serviceWorker.controller?.postMessage({type:'CACHE_ASSETS',urls});
    };
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(registration => {
      if (registration.waiting) setWaiting(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', () => { if (installing.state === 'installed' && navigator.serviceWorker.controller) setWaiting(installing); });
      });
      void registration.update();
      void navigator.serviceWorker.ready.then(cacheAssets);
    }).catch(() => {});
    let reloading = false;
    let controlled = Boolean(navigator.serviceWorker.controller);
    const onChange = () => {
      if (!controlled) { controlled = true; cacheAssets(); return; }
      if (!reloading) { reloading = true; window.location.reload(); }
    };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);
  if (!waiting) return null;
  return <div className="update-banner" role="status"><span>An updated reception desk is ready.</span><button className="button button-secondary" onClick={() => waiting.postMessage({ type: 'SKIP_WAITING' })}><RefreshCw size={16}/>Update now</button></div>;
}
