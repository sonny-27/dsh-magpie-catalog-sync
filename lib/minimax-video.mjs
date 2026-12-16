import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const isMiniMaxVideoModel = id => typeof id === 'string' && /^minimax(?:-code)?\/(?:minimax-)?(?:h\d+(?:-[\w.-]+)?|hailuo-[\w.-]+)$/i.test(id);
const idPattern = /^video_[a-zA-Z0-9_-]{1,128}$/;
const workTimeout = 60000;
const videoDurations = Array.from({ length: 15 }, (_, index) => index + 1);

function videoId(value) {
  if (typeof value !== 'string' || !idPattern.test(value)) throw new Error('请提供 Magpie 返回的 video_ 开头的任务 ID。');
  return value;
}

function progress(result) {
  const text = result?.content?.filter(item => item.type === 'text').map(item => item.text).join('\n').trim();
  if (result?.isError || !text) throw new Error(text || 'Magpie 未返回视频任务结果。');
  const pending = result._meta?.['usemagpie.ai/pending'];
  if (pending) return `${text}\n请调用 magpie_minimax_video_result 查询同一任务 ${videoId(pending)}。`;
  const file = result._meta?.['usemagpie.ai/files']?.[0]?.url;
  const match = /\/v1\/videos\/(video_[a-zA-Z0-9_-]{1,128})\/content\b/.exec(file || text);
  return match ? `${text}\n请调用 magpie_minimax_video_download 保存视频 ${match[1]}。` : text;
}

export function miniMaxVideoTools(controller) {
  async function getVideoConnection() {
    const connection = await controller.getConnection();
    if (!connection.config.minimaxVideoEnabled) throw new Error('请先在 Magpie 订阅设置中启用 MiniMax 视频。');
    if (!connection.key || !connection.baseURL) throw new Error('请先配置 Magpie 网关。');
    return connection;
  }

  async function call(name, args, connection, signal) {
    const result = await controller.gatewayTools.rpc('image', { jsonrpc: '2.0', id: randomUUID(), method: 'tools/call', params: { name, arguments: args } }, { connection, signal });
    return progress(result);
  }

  const tool = (name, description, properties, required, execute) => ({
    name, description, parameters: { type: 'object', properties, required, additionalProperties: false },
    output: { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] },
    execute: (args, context) => {
      const timer = AbortSignal.timeout(workTimeout);
      return execute(args, context?.signal ? AbortSignal.any([context.signal, timer]) : timer);
    },
  });
  const input = { type: 'string', description: 'Magpie 返回的 video_ 开头的视频任务 ID。' };
  return [
    tool('magpie_minimax_generate_video', '用 Magpie 上的 MiniMax 文生视频或图生视频。每次生成都会提交新任务。收到任务 ID 后使用 magpie_minimax_video_result 轮询。', {
      prompt: { type: 'string', description: '要生成的画面、运动和镜头。' },
      model: { type: 'string', description: 'Magpie 的 MiniMax 视频模型 ID。省略时使用订阅中的默认版本。' },
      seconds: { type: 'integer', enum: videoDurations, description: '视频秒数。可用时长取决于模型。' },
      size: { type: 'string', description: '宽高比，例如 16:9 或 9:16。' },
      image: { type: 'string', description: '可选首帧图片 URL、data URL 或当前工作区/DSH 附件路径。' },
      reference_images: { type: 'array', items: { type: 'string' }, description: '可选主体参考图。是否支持取决于视频模型。' },
    }, ['prompt'], async (args, signal) => {
      const connection = await getVideoConnection();
      const models = controller.toolCatalog?.minimaxVideoModels ?? [];
      const model = args.model || connection.config.minimaxVideoModel || models[0];
      if (!isMiniMaxVideoModel(model) || !models.includes(model)) throw new Error('请从当前 Magpie 订阅已发现的 MiniMax 视频版本中选择模型。');
      const { image, reference_images: references, ...parameters } = args;
      const images = [...(image ? [image] : []), ...(references ?? [])];
      const resolved = images.length && controller.resolveReferenceImages
        ? await controller.resolveReferenceImages(images, signal) : images;
      if (resolved.some(item => !/^(https?:\/\/|data:image\/)/i.test(item))) throw new Error('请提供可访问的图片 URL 或有效图片附件。');
      return call('generate_video', { ...parameters, model, ...(image ? { image: resolved[0] } : {}),
        ...(references?.length ? { reference_images: resolved.slice(image ? 1 : 0) } : {}) }, connection, signal);
    }),
    tool('magpie_minimax_video_result', '查询已有视频任务。生成中时用相同 ID 继续查询，完成后调用下载工具。', { id: input }, ['id'],
      async ({ id }, signal) => call('generation_result', { id: videoId(id) }, await getVideoConnection(), signal)),
    tool('magpie_minimax_video_download', '将已完成的视频保存为 DSH 本机 MP4 文件。返回可打开的文件路径。', { id: input }, ['id'],
      async ({ id }, signal) => {
        const task = videoId(id);
        const connection = await getVideoConnection();
        const response = await controller.fetchImpl(`${connection.baseURL}/videos/${task}/content`, {
          headers: { Authorization: `Bearer ${connection.key}` }, redirect: 'error', signal,
        });
        if (!response.ok || !response.body || !/^(video\/mp4|application\/octet-stream)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
          await response.body?.cancel();
          throw new Error(`视频下载未就绪或返回了异常格式（HTTP ${response.status}）。请先查询同一任务。`);
        }
        const directory = path.join(controller.root, 'videos');
        const file = path.join(directory, `${task}.mp4`);
        const temporary = path.join(directory, `${task}.${randomUUID()}.part`);
        try {
          await fs.mkdir(directory, { recursive: true, mode: 0o700 });
          await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal });
          await fs.rename(temporary, file);
        } finally {
          await fs.rm(temporary, { force: true });
        }
        return `视频已保存到 ${file}`;
      }),
  ];
}
