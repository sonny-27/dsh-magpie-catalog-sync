import React from 'react';
import { createRoot } from 'react-dom/client';
import { SubscriptionSettings, startImageBinding } from './lib/settings-ui.mjs';

const id = 'magpie-subscription';
const label = 'Magpie 订阅';
const h = React.createElement;

// The DS Bot 0.4 renderer owns the settings slot. The form uses a separate
// React root so its hooks use the renderer it was built with.
function MagpieSettingsSlot({ readOnly }) {
  if (readOnly) return h('p', null, '请从本机 DSBot 打开 Magpie 订阅设置。');
  return h('div', { ref: element => {
    if (!element) return;
    const root = createRoot(element);
    root.render(h(SubscriptionSettings));
    return () => queueMicrotask(() => root.unmount());
  } });
}

function register() {
  const runtime = globalThis.dsBotPlugins;
  if (typeof runtime?.use !== 'function') return;
  runtime.use({ id, name: label }, ctx => {
    ctx.slot({ name: 'settings.section', id, priority: 86, meta: { label, sync: true } }, MagpieSettingsSlot);
    ctx.effect(startImageBinding);
  });
}

if (document.readyState === 'complete') register();
else window.addEventListener('load', register, { once: true });
