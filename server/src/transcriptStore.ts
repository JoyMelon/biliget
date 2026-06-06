import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, basename } from 'path';
import { loadConfig } from './config.js';
import { getFromTos as tosDownload } from './tos.js';

// ── Types ──────────────────────────────────────────────────────────

export interface TranscriptData {
  text: string;
  success: boolean;
  taskId: string;
  fullJson: any;
  tosUrl?: string;
  tosKey?: string;
}

// ── Cache ───────────────────────────────────────────────────────────

function getCacheDir(): string {
  const config = loadConfig();
  const dir = join(config.audioBaseDir, '.cache', 'transcripts');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function getLocalCachePath(dateDirName: string, fileName: string): string {
  const baseName = fileName.replace(/\.(mp3|wav|m4a|ogg)$/, '');
  return join(getCacheDir(), `${dateDirName}_${baseName}.json`);
}

function loadFromLocalCache(dateDirName: string, fileName: string): TranscriptData | null {
  const config = loadConfig();

  // 1. 先查 .cache/transcripts/ 目录
  const cachePath = getLocalCachePath(dateDirName, fileName);
  if (existsSync(cachePath)) {
    try {
      return JSON.parse(readFileSync(cachePath, 'utf-8'));
    } catch { /* fall through */ }
  }

  // 2. 查 audio/日期/ 目录下的原始转写文件
  const baseName = fileName.replace(/\.(mp3|wav|m4a|ogg)$/, '');
  const legacyPath = join(config.audioBaseDir, dateDirName, `${baseName}_transcript.json`);
  if (existsSync(legacyPath)) {
    try {
      const raw = JSON.parse(readFileSync(legacyPath, 'utf-8'));
      // 原始格式是火山 API 返回体，需要标准化
      const data: TranscriptData = {
        text: raw.result?.text || '',
        success: true,
        taskId: '',
        fullJson: raw,
      };
      // 回写到 .cache 目录
      saveToLocalCache(dateDirName, fileName, data);
      return data;
    } catch { /* fall through */ }
  }

  return null;
}

function saveToLocalCache(dateDirName: string, fileName: string, data: TranscriptData): void {
  try {
    const p = getLocalCachePath(dateDirName, fileName);
    writeFileSync(p, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.error('[transcriptStore] 缓存保存失败:', e);
  }
}

// ── Cloud fetch ─────────────────────────────────────────────────────

async function loadFromTos(dateDirName: string, fileName: string): Promise<TranscriptData | null> {
  const config = loadConfig();
  const baseName = fileName.replace(/\.(mp3|wav|m4a|ogg)$/, '');
  const tosKey = `${config.speech.transcribePrefix}/${dateDirName}/${baseName}_transcript.json`;

  try {
    console.log(`[transcriptStore] 从 TOS 拉取: ${tosKey}`);
    const raw = await tosDownload(tosKey);
    const data = JSON.parse(raw) as TranscriptData;
    // Normalize: the TOS file might be the raw API result, wrap it
    if (!data.fullJson && !data.text) {
      // Raw API response format
      return {
        text: (data as any).result?.text || '',
        success: true,
        taskId: '',
        fullJson: data,
        tosKey,
      } as TranscriptData;
    }
    return { ...data, tosKey };
  } catch (e: any) {
    console.error(`[transcriptStore] TOS 查询失败: ${e.message}`);
    return null;
  }
}

// ── Public API ──────────────────────────────────────────────────────

/**
 * 获取转写数据。优先级：内存 → 本地缓存 → TOS 云端
 */
export async function getTranscript(dateDirName: string, fileName: string): Promise<TranscriptData | null> {
  // 1. 本地缓存
  const cached = loadFromLocalCache(dateDirName, fileName);
  if (cached) {
    console.log(`[transcriptStore] 本地缓存命中: ${fileName}`);
    return cached;
  }

  // 2. TOS 云端
  const cloudData = await loadFromTos(dateDirName, fileName);
  if (cloudData) {
    // 回写本地缓存
    saveToLocalCache(dateDirName, fileName, cloudData);
    console.log(`[transcriptStore] TOS 查询成功，已缓存: ${fileName}`);
    return cloudData;
  }

  return null;
}

/**
 * 主动缓存转写数据（下载流程完成后调用）
 */
export function cacheTranscript(dateDirName: string, fileName: string, data: TranscriptData): void {
  saveToLocalCache(dateDirName, fileName, data);
}
