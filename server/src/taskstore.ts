import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { join, basename, extname } from 'path';
import { loadConfig } from './config.js';

// ── Types ──────────────────────────────────────────────────────────

export interface TaskPhase {
  id: string;
  label: string;
  percent: number;
  message: string;
}

export interface TaskEntry {
  id: string;
  url: string;
  bvid: string;
  title: string;
  status: 'parsing' | 'downloading' | 'converting' | 'uploading' | 'transcribing' | 'completed' | 'failed';
  phases: TaskPhase[];
  result?: any;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

// ── In-memory store ────────────────────────────────────────────────

let tasks: TaskEntry[] = [];
let storagePath = '';

const DEFAULT_PHASES: TaskPhase[] = [
  { id: 'parse', label: '链接解析', percent: 0, message: '等待中...' },
  { id: 'download', label: '音频下载', percent: 0, message: '等待中...' },
  { id: 'convert', label: '格式转换', percent: 0, message: '等待中...' },
  { id: 'upload', label: 'TOS上传', percent: 0, message: '等待中...' },
  { id: 'transcribe', label: '语音转写', percent: 0, message: '等待中...' },
];

// ── Persistence ────────────────────────────────────────────────────

function getStoragePath(): string {
  if (!storagePath) {
    const dir = loadConfig().audioBaseDir;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    storagePath = join(dir, '.tasks.json');
  }
  return storagePath;
}

function saveToFile(): void {
  const p = getStoragePath();
  let lastErr: any;
  for (let i = 0; i < 3; i++) {
    try {
      writeFileSync(p, JSON.stringify(tasks, null, 2), 'utf-8');
      return;
    } catch (e) {
      lastErr = e;
      if (i < 2) {
        // 文件锁冲突，等 100ms 重试
        const start = Date.now();
        while (Date.now() - start < 100) { /* busy-wait for sync context */ }
      }
    }
  }
  console.error('[taskstore] 无法保存任务数据:', lastErr);
}

function loadFromFile(): void {
  const p = getStoragePath();
  if (!existsSync(p)) return;
  try {
    const raw = readFileSync(p, 'utf-8');
    const loaded = JSON.parse(raw) as TaskEntry[];
    if (Array.isArray(loaded)) {
      tasks = loaded;
      console.log(`[taskstore] 从文件加载了 ${tasks.length} 条历史任务`);
    }
  } catch (e) {
    console.error('[taskstore] 加载任务文件失败，将重建:', e);
    tasks = [];
  }
}

// ── Rebuild from local files ───────────────────────────────────────

/**
 * 扫描本地音频目录，找出所有已存在的 mp3 文件，
 * 为没有匹配任务的文件自动创建 completed 任务记录。
 */
function scanLocalFiles(): void {
  const audioDir = loadConfig().audioBaseDir;
  if (!existsSync(audioDir)) return;

  const existingPaths = new Set<string>();
  for (const t of tasks) {
    if (t.result?.filePath) existingPaths.add(t.result.filePath);
  }

  let newCount = 0;

  try {
    const dateDirs = readdirSync(audioDir, { withFileTypes: true })
      .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name));

    for (const dd of dateDirs) {
      const datePath = join(audioDir, dd.name);
      const files = readdirSync(datePath, { withFileTypes: true })
        .filter(f => f.isFile() && extname(f.name).toLowerCase() === '.mp3');

      for (const f of files) {
        const filePath = join(datePath, f.name);
        if (existingPaths.has(filePath)) continue;

        const fileName = basename(f.name, '.mp3');
        const now = new Date().toISOString();
        const id = 'local_' + fileName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '_').slice(0, 20) + '_' + Date.now().toString(36);

        const task: TaskEntry = {
          id,
          url: '',
          bvid: '',
          title: fileName,
          status: 'completed',
          phases: DEFAULT_PHASES.map(p => ({ ...p, percent: 100, message: '已完成' })),
          result: {
            title: fileName,
            bvid: '',
            fileName: f.name,
            dateDirName: dd.name,
            filePath,
          },
          createdAt: now,
          updatedAt: now,
        };
        tasks.unshift(task);
        existingPaths.add(filePath);
        newCount++;
        console.log(`[taskstore] 自动发现: ${filePath}`);
      }
    }
  } catch (e) {
    console.error('[taskstore] 扫描本地文件失败:', e);
  }

  // 只在发现新文件时保存
  if (newCount > 0) saveToFile();
}

// ── Public API ─────────────────────────────────────────────────────

export function initStore(): void {
  loadFromFile();
  // 扫描本地文件寻找孤儿 MP3（延迟执行，让 TOS 客户端先初始化）
  setImmediate(() => scanLocalFiles());
}

export function createTask(url: string): TaskEntry {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const now = new Date().toISOString();

  const task: TaskEntry = {
    id,
    url,
    bvid: '',
    title: '',
    status: 'parsing',
    phases: DEFAULT_PHASES.map(p => ({ ...p })),
    createdAt: now,
    updatedAt: now,
  };

  tasks.unshift(task);
  saveToFile();
  return task;
}

export function updateTaskPhase(
  taskId: string,
  status: TaskEntry['status'],
  phaseId: string,
  percent: number,
  message: string,
): void {
  const task = tasks.find(t => t.id === taskId);
  if (!task) return;

  task.status = status;
  task.updatedAt = new Date().toISOString();

  const phase = task.phases.find(p => p.id === phaseId);
  if (phase) {
    phase.percent = percent;
    phase.message = message;
  }

  // Auto-complete preceding phases
  const phaseOrder = ['parse', 'download', 'convert', 'upload', 'transcribe'];
  const currentIdx = phaseOrder.indexOf(phaseId);
  for (let i = 0; i < currentIdx; i++) {
    const p = task.phases[i];
    if (p.percent < 100) {
      p.percent = 100;
      p.message = '已完成';
    }
  }

  saveToFile();
}

export function setTaskResult(taskId: string, result: any): void {
  const task = tasks.find(t => t.id === taskId);
  if (!task) return;

  // Check for duplicate result (same file path) 
  if (result.filePath && !task.result?.filePath) {
    const existing = tasks.find(t => t.result?.filePath === result.filePath && t.id !== taskId);
    if (existing) {
      console.log(`[taskstore] 检测到重复文件 ${result.filePath}，合并不创建新记录`);
    }
  }

  task.result = result;
  task.title = result.title || '';
  task.bvid = result.bvid || '';
  task.status = 'completed';
  task.updatedAt = new Date().toISOString();

  task.phases.forEach(p => {
    p.percent = 100;
    p.message = '已完成';
  });

  saveToFile();
}

export function setTaskError(taskId: string, error: string): void {
  const task = tasks.find(t => t.id === taskId);
  if (!task) return;
  task.status = 'failed';
  task.error = error;
  task.updatedAt = new Date().toISOString();
  saveToFile();
}

export function getTask(taskId: string): TaskEntry | undefined {
  return tasks.find(t => t.id === taskId);
}

export function getAllTasks(): TaskEntry[] {
  return tasks;
}
