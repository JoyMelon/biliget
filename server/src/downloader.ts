import { createWriteStream, existsSync, mkdirSync } from 'fs';
import { unlink } from 'fs/promises';
import { spawn } from 'child_process';
import { join } from 'path';
import { env } from 'process';
import { cacheTranscript } from './transcriptStore.js';

const AUDIO_BASE_DIR = 'J:\\TraeLibrary\\biliget\\audio';
const TEMP_DIR = join(AUDIO_BASE_DIR, '.temp');

function getTempDir(): string {
  if (!existsSync(TEMP_DIR)) {
    mkdirSync(TEMP_DIR, { recursive: true });
  }
  return TEMP_DIR;
}

let enableTosSync = false;

export function setTosSyncEnabled(enabled: boolean) {
  enableTosSync = enabled;
}

function getFfmpegPath(): string {
  const paths = (env.Path || env.PATH || '').split(';');
  for (const p of paths) {
    try {
      const fullPath = join(p.trim(), 'ffmpeg.exe');
      if (existsSync(fullPath)) return fullPath;
    } catch {}
  }
  const commonPaths = [
    'C:\\Users\\15652\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-8.1.1-full_build\\bin',
    'C:\\ProgramData\\chocolatey\\bin',
  ];
  for (const p of commonPaths) {
    try {
      const fullPath = join(p, 'ffmpeg.exe');
      if (existsSync(fullPath)) return fullPath;
    } catch {}
  }
  return 'ffmpeg';
}

function getDateDir(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function ensureOutputDir(): string {
  const dateDir = getDateDir();
  const fullPath = join(AUDIO_BASE_DIR, dateDir);
  try {
    if (!existsSync(AUDIO_BASE_DIR)) {
      mkdirSync(AUDIO_BASE_DIR, { recursive: true });
    }
    if (!existsSync(fullPath)) {
      mkdirSync(fullPath);
    }
  } catch (err: any) {
    throw new Error(`创建输出目录失败: ${err.message}`);
  }
  return fullPath;
}

async function downloadFile(url: string, destPath: string, onProgress?: (downloaded: number, total: number) => void): Promise<void> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      'Referer': 'https://www.bilibili.com',
    },
  });

  if (!response.ok) {
    throw new Error(`下载失败: HTTP ${response.status}`);
  }

  const totalSize = parseInt(response.headers.get('content-length') || '0', 10);
  const reader = response.body!.getReader();
  const writer = createWriteStream(destPath);

  let downloaded = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      writer.write(Buffer.from(value));
      downloaded += value.length;
      if (onProgress && totalSize > 0) {
        onProgress(downloaded, totalSize);
      }
    }
  } finally {
    writer.close();
  }

  await new Promise<void>((resolve, reject) => {
    writer.on('finish', resolve);
    writer.on('error', reject);
  });
}

function convertAudio(inputPath: string, outputPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ffmpegPath = getFfmpegPath();
    const ffmpeg = spawn(ffmpegPath, [
      '-hide_banner',
      '-i', inputPath,
      '-vn',
      '-ar', '44100',
      '-ac', '2',
      '-y',
      outputPath,
    ]);

    let stderr = '';
    ffmpeg.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });

    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg 转换失败 (退出码 ${code}): ${stderr.slice(-200)}`));
      }
    });

    ffmpeg.on('error', (err) => {
      reject(new Error(`启动 FFmpeg 失败: ${err.message}`));
    });
  });
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, '_').trim() || 'downloaded_audio';
}

export interface TosFileInfo {
  key: string;
  url: string;
  size: number;
}

export interface TranscriptInfo {
  text: string;
  success: boolean;
  taskId: string;
  fullJson: any;
  tosUrl?: string;
  tosKey?: string;
}

export interface DownloadResult {
  filePath: string;
  title: string;
  dateDir: string;
  dateDirName: string;
  fileName: string;
  tos?: TosFileInfo;
  transcript?: TranscriptInfo;
}

export type PhaseCallback = (phaseId: string, percent: number, message: string) => void;

export async function downloadAudio(
  url: string,
  onProgress?: (message: string) => void,
  onPhase?: PhaseCallback,
): Promise<DownloadResult> {
  const { extractBvid, getDownloadUrls } = await import('./bilibili.js');

  const bvid = extractBvid(url);
  if (!bvid) {
    throw new Error('无法从 URL 中提取 BVID，请确认是有效的 B站视频链接');
  }

  onProgress?.(`正在获取视频信息 (BVID: ${bvid})...`);
  onPhase?.('parse', 30, `正在解析 BVID: ${bvid}`);
  const info = await getDownloadUrls(bvid);
  onPhase?.('parse', 100, `解析完成: ${info.title}`);

  const safeTitle = sanitizeFileName(info.title);
  const dateDirName = getDateDir();
  const dateDirFull = ensureOutputDir();
  const fileName = `${safeTitle}.mp3`;
  const localOutputPath = join(dateDirFull, fileName);

  const tempDir = getTempDir();
  const rawAudioPath = join(tempDir, `${safeTitle}_raw.m4s`);
  const tempMp3Path = join(tempDir, `${safeTitle}.mp3`);

  onProgress?.(`正在下载音频: ${info.title}...`);
  onPhase?.('download', 5, `开始下载: ${info.title}`);
  await downloadFile(info.audioUrl, rawAudioPath, (downloaded, total) => {
    const pct = Math.round((downloaded / total) * 100);
    onProgress?.(`下载中: ${pct}% (${(downloaded / 1024 / 1024).toFixed(1)}MB / ${(total / 1024 / 1024).toFixed(1)}MB)`);
    onPhase?.('download', pct, `${(downloaded / 1024 / 1024).toFixed(1)}MB / ${(total / 1024 / 1024).toFixed(1)}MB`);
  });

  onProgress?.('正在使用 FFmpeg 转换音频格式...');
  onPhase?.('convert', 20, '正在转换音频格式...');
  await convertAudio(rawAudioPath, tempMp3Path);
  onPhase?.('convert', 100, '格式转换完成');
  await unlink(rawAudioPath).catch(() => {});

  const result: DownloadResult = {
    filePath: localOutputPath,
    title: info.title,
    dateDir: dateDirFull,
    dateDirName,
    fileName,
  };

  if (enableTosSync) {
    try {
      const tosModule = await import('./tos.js');
      onProgress?.(`正在上传到 TOS...`);
      onPhase?.('upload', 10, '正在上传到 TOS...');
      const tosResult = await tosModule.uploadToTos(tempMp3Path, dateDirName, fileName, onProgress);
      onPhase?.('upload', 60, '上传完成，正在拉取...');

      onProgress?.(`正在从 TOS 拉取到本地...`);
      await tosModule.downloadFromTos(tosResult.key, localOutputPath, onProgress);
      onPhase?.('upload', 100, 'TOS 同步完成');

      result.tos = {
        key: tosResult.key,
        url: tosResult.url,
        size: tosResult.size,
      };
    } catch (err: any) {
      onProgress?.(`⚠️ TOS 操作失败: ${err.message}`);
    }

    if (result.tos?.key) {
      try {
        const { transcribeAudio } = await import('./transcribe.js');
        const tosModule = await import('./tos.js');
        const signedUrl = tosModule.getPresignedAudioUrl(result.tos.key, 7200);
        onProgress?.(`生成预签名URL，有效期2小时`);
        onPhase?.('transcribe', 10, '提交转写任务...');
        const transcriptResult = await transcribeAudio(
          signedUrl,
          dateDirFull,
          fileName,
          onProgress,
        );
        onPhase?.('transcribe', 100, '转写完成');
        result.transcript = {
          text: transcriptResult.text,
          success: transcriptResult.success,
          taskId: transcriptResult.taskId,
          fullJson: transcriptResult.fullJson,
          tosUrl: transcriptResult.tosUrl,
          tosKey: transcriptResult.tosKey,
        };

        // 主动缓存转写数据
        cacheTranscript(dateDirName, fileName, result.transcript);
      } catch (err: any) {
        onProgress?.(`⚠️ 语音转写失败: ${err.message}`);
      }
    }
  } else {
    const { rename } = await import('fs/promises');
    try {
      await rename(tempMp3Path, localOutputPath);
    } catch {
      const { copyFileSync, unlinkSync } = await import('fs');
      copyFileSync(tempMp3Path, localOutputPath);
      unlinkSync(tempMp3Path);
    }
  }

  await unlink(tempMp3Path).catch(() => {});

  onProgress?.(`✅ 处理完成! 文件: ${localOutputPath}`);

  return result;
}
