import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { hasNativeDsBotUiLoader, installDsBotSettings } from '../lib/dsbot-settings.mjs';

test('distributed client loads through the actual classic-script module contract', () => {
  let registered;
  const context = vm.createContext({ window: { __ModuleLoader__: { load: entry => { registered = entry; } } } });
  vm.runInContext(fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'), context);
  assert.equal(registered.id, 'dsh-magpie-catalog-sync');
  const exports = registered.factory(name => { assert.equal(name, 'react'); return { createElement() {} }; });
  assert.equal(typeof exports.apply, 'function');
  assert.ok(Array.isArray(exports.inject));
  assert.equal(Object.prototype.toString.call(exports), '[object Module]');
});

test('DS Bot 0.5 ESM UI bundle exports apply and default functions', async () => {
  const mod = await import(new URL('../dsbot-client.js', import.meta.url));
  assert.equal(typeof mod.apply, 'function');
  assert.equal(typeof mod.default, 'function');
  assert.equal(mod.default, mod.apply);
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dsBot?.ui?.entry, './dsbot-client.js');
});

test('installDsBotSettings skips legacy root HTML injection when DS Bot 0.5 native UI plugin loader is active', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'magpie-dsbot-profile-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: ['dsbot-engine'] } } }));
  const registered = [];
  const server = {
    responderFor: route => route === '/api/ui-plugins/manifest' ? { resource: () => new Response('{}') } : undefined,
    register: route => { registered.push(route); return () => {}; },
  };
  assert.equal(hasNativeDsBotUiLoader(server), true);
  installDsBotSettings({
    webServer: server,
    connection: { fetch: { register: () => { registered.push('fetch'); return () => {}; } } },
    effect: fn => fn(),
  }, dir);
  assert.deepEqual(registered, []);
});
