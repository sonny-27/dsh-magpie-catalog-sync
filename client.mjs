import { registerSubscriptionUI } from './lib/settings-ui.mjs';
import { startSpeedButton } from './lib/speed-button.mjs';

export const inject = ['slots'];

export function apply(ctx) {
  registerSubscriptionUI(ctx);
  ctx.effect(startSpeedButton, 'magpie-catalog-sync:dsbot-speed-button');
}
