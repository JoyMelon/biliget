#!/usr/bin/env node

import 'dotenv/config';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import express from 'express';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, readdirSync, statSync, createReadStream } from 'fs';
import { loadConfig } from './config.js';
import { setTosSyncEnabled } from './downloader.js';
import { createTask, updateTaskPhase, setTaskResult, setTaskError, getAllTasks, getTask, initStore } from './taskstore.js';
import { getTranscript } from './transcriptStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const config = loadConfig();
const AUDIO_BASE_DIR = config.audioBaseDir;
const tosConfig = config.tos;

setTosSyncEnabled(true);
initStore(); // 从本地 JSON 文件恢复历史任务

function createMcpServer() {
  const server = new Server(
    {
      name: 'biliget-mcp',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'download_bilibili_audio',
        description: '下载 B站(Bilibili)视频的音频文件，保存到本地目录并按日期归档，自动同步到火山引擎对象存储 TOS',
        inputSchema: {
          type: 'object',
          properties: {
            url: {
              type: 'string',
              description: 'B站视频链接 (例如: https://www.bilibili.com/video/BV1xx411c7mD)',
            },
          },
          required: ['url'],
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name !== 'download_bilibili_audio') {
      throw new Error(`未知工具: ${request.params.name}`);
    }

    const url = String(request.params.arguments?.url || '');
    if (!url) {
      throw new Error('请提供 B站视频链接');
    }

    const { downloadAudio } = await import('./downloader.js');

    const progressMessages: string[] = [];
    const result = await downloadAudio(url, (msg) => {
      progressMessages.push(msg);
      console.error(`[biliget] ${msg}`);
    });

    const lines: string[] = [
      `✅ 下载完成!`,
      `视频标题: ${result.title}`,
      `本地文件: ${result.filePath}`,
    ];

    if (result.tos) {
      lines.push('');
      lines.push(`☁️ 已同步到 TOS:`);
      lines.push(`   Key: ${result.tos.key}`);
      lines.push(`   URL: ${result.tos.url}`);
    }

    if (result.transcript?.success) {
      lines.push('');
      lines.push(`📝 豆包语音转写结果:`);
      lines.push(`   文本: ${result.transcript.text.slice(0, 200)}${result.transcript.text.length > 200 ? '...' : ''}`);
      if (result.transcript.tosUrl) {
        lines.push(`   转写文件: ${result.transcript.tosUrl}`);
      }
    }

    lines.push('');
    lines.push(...progressMessages.map(m => `> ${m}`));

    return {
      content: [
        {
          type: 'text',
          text: lines.join('\n'),
        },
      ],
    };
  });

  return server;
}

function createWebServer(port: number = 3721) {
  const app = express();

  app.use(express.json());

  const publicPath = join(__dirname, '..', 'public');

  app.get('/api/tos-status', (_req, res) => {
    res.json({
      enabled: true,
      bucket: tosConfig.bucket,
      prefix: tosConfig.prefix,
      region: tosConfig.region,
      endpoint: tosConfig.endpoint,
    });
  });

  app.get('/api/tos-list', async (_req, res) => {
    try {
      const { listAllObjects, getObjectContent } = await import('./tos.js');
      const prefixes = ['audio-bilibili/', 'transcribe/', 'prompt/', ''];
      const seen = new Set<string>();
      const allObjects: { key: string; size: number }[] = [];
      for (const p of prefixes) {
        const objs = await listAllObjects(p || undefined);
        for (const o of objs) {
          if (!seen.has(o.key)) {
            seen.add(o.key);
            allObjects.push(o);
          }
        }
      }
      const files = [];
      for (const obj of allObjects) {
        let content = '';
        if (obj.size > 0 && obj.size < 50 * 1024) {
          try {
            content = await getObjectContent(obj.key);
          } catch (e: any) {
            content = `[读取错误: ${e.message}]`;
          }
        } else if (obj.size >= 50 * 1024) {
          content = '[二进制/大文件,跳过内容展示]';
        }
        files.push({
          key: obj.key,
          sizeBytes: obj.size,
          sizeKB: (obj.size / 1024).toFixed(1),
          content,
        });
      }
      res.json({ total: allObjects.length, files });
    } catch (err: any) {
      res.status(500).json({ error: err.message || '获取文件列表失败' });
    }
  });

  app.post('/api/download', async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) {
        res.status(400).json({ error: '请提供 B站视频链接' });
        return;
      }

      const task = createTask(url);
      const taskId = task.id;

      // Respond immediately with task ID so frontend can poll
      res.json({
        success: true,
        taskId,
        status: 'parsing',
        message: '任务已创建',
      });

      // Run download async
      const { downloadAudio } = await import('./downloader.js');

      const progressMessages: string[] = [];
      try {
        const result = await downloadAudio(
          url,
          (msg) => {
            progressMessages.push(msg);
            console.error(`[biliget-web] ${msg}`);
          },
          (phaseId, percent, message) => {
            const statusMap: Record<string, any> = {
              parse: 'parsing', download: 'downloading', convert: 'converting',
              upload: 'uploading', transcribe: 'transcribing',
            };
            updateTaskPhase(taskId, statusMap[phaseId] || 'downloading', phaseId, percent, message);
          },
        );

        setTaskResult(taskId, {
          bvid: url,
          title: result.title,
          filePath: result.filePath,
          dateDir: result.dateDir,
          dateDirName: result.dateDirName,
          fileName: result.fileName,
          logs: progressMessages,
          tos: result.tos || null,
          transcript: result.transcript || null,
        });
      } catch (err: any) {
        setTaskError(taskId, err.message || '下载失败');
        console.error(`[biliget-web] 任务 ${taskId} 失败: ${err.message}`);
      }
    } catch (err: any) {
      res.status(500).json({ error: err.message || '下载失败' });
    }
  });

  app.get('/api/tasks', (_req, res) => {
    const tasks = getAllTasks();
    res.json({ tasks });
  });

  app.get('/api/tasks/:id', async (req, res) => {
    const task = getTask(req.params.id);
    if (!task) {
      res.status(404).json({ error: '任务不存在' });
      return;
    }

    // 如果是已完成的任务但没有转写数据，尝试从缓存/TOS 加载
    if (task.status === 'completed' && task.result?.dateDirName && task.result?.fileName && !task.result.transcript) {
      try {
        const transcript = await getTranscript(task.result.dateDirName, task.result.fileName);
        if (transcript) {
          task.result.transcript = transcript;
          console.log(`[api] 为任务 ${task.id} 加载了转写数据 (${transcript.fullJson?.result?.utterances?.length || 0} 句)`);
        }
      } catch (e: any) {
        console.error(`[api] 加载转写失败: ${e.message}`);
      }
    }

    res.json(task);
  });

  // Serve audio files for playback
  app.get('/api/audio/:dateDir/:fileName', (req, res) => {
    const { dateDir, fileName } = req.params;
    const filePath = join(AUDIO_BASE_DIR, dateDir, fileName);

    if (!existsSync(filePath)) {
      res.status(404).json({ error: '文件不存在' });
      return;
    }

    const stat = statSync(filePath);
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
    });

    const stream = createReadStream(filePath);
    stream.pipe(res);
  });

  app.get('/api/files', (_req, res) => {
    const dirs: { date: string; files: { name: string; size: string; path: string }[] }[] = [];

    if (existsSync(AUDIO_BASE_DIR)) {
      const dateDirs = readdirSync(AUDIO_BASE_DIR).sort().reverse();
      for (const dateDir of dateDirs) {
        const fullPath = join(AUDIO_BASE_DIR, dateDir);
        if (statSync(fullPath).isDirectory()) {
          const files = readdirSync(fullPath)
            .filter((f: string) => f.endsWith('.mp3') || f.endsWith('.wav') || f.endsWith('.m4a'))
            .map((f: string) => {
              const fpath = join(fullPath, f);
              const size = (statSync(fpath).size / 1024 / 1024).toFixed(1) + 'MB';
              return { name: f, size, path: fpath };
            });
          dirs.push({ date: dateDir, files });
        }
      }
    }

    res.json({ audioBaseDir: AUDIO_BASE_DIR, dirs, tosBucket: tosConfig.bucket, tosPrefix: tosConfig.prefix });
  });

  app.use(express.static(publicPath, { index: false }));

  // SPA fallback: serve index.html for all non-API routes
  app.get('*', (_req, res) => {
    const indexPath = join(publicPath, 'index.html');
    if (existsSync(indexPath)) {
      res.sendFile(indexPath);
    } else {
      res.status(404).json({ error: 'Not found' });
    }
  });

  return app;
}

function ensurePath() {
  const machinePath = process.env['Path'] || '';
  const userPath = process.env['PATH'] || '';
  const combined = machinePath + ';' + userPath;
  const paths = combined.split(';').filter(Boolean);
  const uniquePaths = [...new Set(paths)].join(';');
  process.env.Path = uniquePaths;
  process.env.PATH = uniquePaths;
}

async function main() {
  ensurePath();

  const args = process.argv.slice(2);

  if (args.includes('--web') || args.includes('-w')) {
    const portIndex = args.indexOf('--port');
    const port = portIndex !== -1 ? parseInt(args[portIndex + 1], 10) : 3721;

    const app = createWebServer(port);
    app.listen(port, () => {
      console.error(`[biliget-web] 服务已启动: http://localhost:${port}`);
      console.error(`[biliget-web] 音频保存目录: ${AUDIO_BASE_DIR}`);
      console.error(`[biliget-web] TOS 同步已启用: ${tosConfig.bucket}/${tosConfig.prefix}`);
    });
  } else {
    const server = createMcpServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('[biliget-mcp] MCP Server 已启动 (stdio)');
    console.error(`[biliget-mcp] TOS 同步已启用: ${tosConfig.bucket}/${tosConfig.prefix}`);
  }
}

main().catch((err) => {
  console.error('[biliget] 启动失败:', err);
  process.exit(1);
});
