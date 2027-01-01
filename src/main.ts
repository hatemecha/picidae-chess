import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { app, initApp } from './lib/state.svelte'
import { maybeAutoSync } from './lib/sync.svelte'
import { asset } from './lib/asset'
import { setUpdateHandler } from './lib/update'

mount(App, { target: document.getElementById('app')! })
void initApp().then(() => {
  void maybeAutoSync()
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(asset('sw.js'))
      .then((reg) => {
        const watch = (worker: ServiceWorker | null) => {
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) app.updateAvailable = true
          })
        }
        setUpdateHandler(() => {
          navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
          reg.waiting?.postMessage('skipWaiting')
        })
        if (reg.waiting && navigator.serviceWorker.controller) app.updateAvailable = true
        reg.addEventListener('updatefound', () => watch(reg.installing))
      })
      .catch(() => {
        /* offline support is best-effort */
      })
  })
}
