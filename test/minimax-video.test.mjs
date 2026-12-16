import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { GatewayTools } from '../lib/gateway-tools.mjs';
import { miniMaxVideoTools } from '../lib/minimax-video.mjs';

const baseURL = 'https://video.example/v1';
const key = 'test-media-authorization';
const model = 'minimax-code/MiniMax-H3';
const id = 'video_fixture';

test('MiniMax tools share the subscription key and continue an existing video through download', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'magpie-minimax-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const calls = [];
  const config = { minimaxVideoEnabled: true, minimaxVideoModel: model };
  const getConnection = async () => ({ baseURL, key, config });
  const fetchImpl = async (url, options) => {
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + key);
    assert.equal(options.redirect, 'error');
    if (url === `${baseURL}/videos/${id}/content`) return new Response('mock video', { headers: { 'Content-Type': 'video/mp4' } });
    const message = JSON.parse(options.body);
    if (message.method === 'tools/list') return Response.json({ result: { tools: url.endsWith('/image') ? [{
      name: 'generate_video', inputSchema: { properties: { model: { enum: [model, 'minimax-code/MiniMax-H3-Max', 'gemini/Veo'] } } },
    }] : [] } });
    calls.push(message.params);
    const content = [{ type: 'text', text: message.params.name === 'generate_video' ? 'Pending' : `Ready: ${baseURL}/videos/${id}/content` }];
    return Response.json({ result: { content, _meta: message.params.name === 'generate_video' ? { 'usemagpie.ai/pending': id } : {} } });
  };
  const gatewayTools = new GatewayTools({ getConnection, fetchImpl });
  const toolCatalog = await gatewayTools.discover();
  assert.deepEqual(toolCatalog.minimaxVideoModels, [model, 'minimax-code/MiniMax-H3-Max']);
  const [generate, result, download] = miniMaxVideoTools({ root, getConnection, gatewayTools, fetchImpl, toolCatalog });
  await assert.rejects(generate.execute({ model: 'gemini/Veo', prompt: 'fixture' }), /MiniMax/);
  await assert.rejects(download.execute({ id: '../test' }), /video_/);
  assert.match(await generate.execute({ prompt: 'fixture', seconds: 5 }), /magpie_minimax_video_result.*video_fixture/);
  assert.match(await result.execute({ id }), /magpie_minimax_video_download/);
  assert.match(await download.execute({ id }), /video_fixture\.mp4/);
  assert.deepEqual(calls, [
    { name: 'generate_video', arguments: { prompt: 'fixture', seconds: 5, model } },
    { name: 'generation_result', arguments: { id } },
  ]);
  assert.deepEqual(await fs.readdir(path.join(root, 'videos')), ['video_fixture.mp4']);
  assert.equal(await fs.readFile(path.join(root, 'videos', `${id}.mp4`), 'utf8'), 'mock video');
  config.minimaxVideoEnabled = false;
  await assert.rejects(generate.execute({ prompt: 'fixture' }), /启用/);
});
