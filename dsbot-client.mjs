import React from 'react';
import { createRoot } from 'react-dom/client';
import { SubscriptionSettings, startImageBinding } from './lib/settings-ui.mjs';
import { startSpeedButton } from './lib/speed-button.mjs';

const id = 'magpie-subscription';
const label = 'Magpie 订阅';
const h = React.createElement;
const mounts = new WeakMap();

// The DS Bot renderer owns the settings slot. The form uses a separate
// React root so its hooks use the renderer it was built with.
function MagpieSettingsSlot({ readOnly }) {
  if (readOnly) return h('p', null, '请从本机 DSBot 打开 Magpie 订阅设置。');
  return h('div', { ref: element => {
    if (!element) return;
    let record = mounts.get(element);
    if (!record) {
      record = { root: createRoot(element), release: null };
      mounts.set(element, record);
    }
    const release = () => queueMicrotask(() => {
      if (record.release !== release) return;
      mounts.delete(element);
      record.root.unmount();
    });
    record.release = release;
    record.root.render(h(SubscriptionSettings));
    return release;
  } });
}

// Native DS Bot 0.5+ UI plugin entry (`package.json` `dsBot.ui`).
export function apply(ctx) {
  ctx.slot({ name: 'settings.section', id, priority: 86, meta: { label, sync: true } }, MagpieSettingsSlot);
  ctx.effect(startImageBinding);
  ctx.effect(startSpeedButton);
}

export default apply;

// Legacy DS Bot 0.4.1 fallback when injected via `?legacy=1`.
function registerLegacy() {
  const runtime = globalThis.dsBotPlugins;
  if (typeof runtime?.use !== 'function') return;
  runtime.use({ id, name: label }, apply);
}

try {
  if (typeof import.meta?.url === 'string' && new URL(import.meta.url).searchParams.get('legacy') === '1') {
    if (document.readyState === 'complete') registerLegacy();
    else window.addEventListener('load', registerLegacy, { once: true });
  }
} catch { /* Non-browser / test evaluation. */ }
