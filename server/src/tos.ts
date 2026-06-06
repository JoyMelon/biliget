import { TosClient, TosClientError, TosServerError } from '@volcengine/tos-sdk';
import { createReadStream, statSync, createWriteStream } from 'fs';
import { join, dirname } from 'path';
import { mkdirSync, existsSync } from 'fs';
import { Buffer } from 'buffer';
import { loadConfig, TosConfig } from './config.js';

let client: TosClient | null = null;
let tosConfig: TosConfig | null = null;

function getClient(): TosClient {
  if (!client) {
    const config = loadConfig();
    tosConfig = config.tos;
    client = new TosClient({
      accessKeyId: tosConfig.accessKeyId,
      accessKeySecret: tosConfig.secretAccessKey,
      region: tosConfig.region,
      endpoint: tosConfig.endpoint,
    });
  }
  return client;
}

function getTosKey(localFilePath: string, dateDir: string, fileName: string): string {
  const config = loadConfig();
  const prefix = config.tos.prefix.replace(/^\/+|\/+$/g, '');
  return `${prefix}/${dateDir}/${fileName}`;
}

export interface TosUploadResult {
  key: string;
  bucket: string;
  url: string;
  size: number;
}

export async function uploadToTos(
  localFilePath: string,
  dateDir: string,
  fileName: string,
  onProgress?: (message: string) => void,
): Promise<TosUploadResult> {
  const c = getClient();
  const config = loadConfig();
  const key = getTosKey(localFilePath, dateDir, fileName);
  const bucket = config.tos.bucket;
  const stats = statSync(localFilePath);
  const fileSize = stats.size;

  onProgress?.(`正在上传到 TOS: ${key} (${(fileSize / 1024 / 1024).toFixed(1)}MB)...`);

  try {
    await c.putObject({
      bucket,
      key,
      body: createReadStream(localFilePath),
    });

    const url = `https://${bucket}.${config.tos.endpoint}/${key}`;

    onProgress?.(`TOS 上传完成: ${url}`);

    return {
      key,
      bucket,
      url,
      size: fileSize,
    };
  } catch (error: any) {
    if (error instanceof TosClientError) {
      throw new Error(`TOS 客户端错误: ${error.message}`);
    } else if (error instanceof TosServerError) {
      throw new Error(`TOS 服务端错误 (${error.statusCode}): ${error.message}`);
    }
    throw new Error(`TOS 上传失败: ${error.message}`);
  }
}

export async function downloadFromTos(
  objectKey: string,
  localFilePath: string,
  onProgress?: (message: string) => void,
): Promise<void> {
  const c = getClient();
  const config = loadConfig();

  onProgress?.(`正在从 TOS 拉取到本地: ${objectKey}...`);

  const dir = dirname(localFilePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  try {
    const response = await c.getObjectV2({
      bucket: config.tos.bucket,
      key: objectKey,
    });

    const reader = response.data.content;
    const writer = createWriteStream(localFilePath);
    reader.pipe(writer);

    await new Promise<void>((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
      reader.on('error', reject);
    });

    onProgress?.(`本地文件已保存: ${localFilePath}`);
  } catch (error: any) {
    if (error instanceof TosClientError) {
      throw new Error(`TOS 客户端错误: ${error.message}`);
    } else if (error instanceof TosServerError) {
      throw new Error(`TOS 服务端错误 (${error.statusCode}): ${error.message}`);
    }
    throw new Error(`TOS 下载失败: ${error.message}`);
  }
}

export async function uploadTextToTos(
  objectKey: string,
  content: string,
  contentType: string,
): Promise<void> {
  const c = getClient();
  const config = loadConfig();

  await c.putObject({
    bucket: config.tos.bucket,
    key: objectKey,
    body: Buffer.from(content, 'utf-8'),
    contentType,
  });
}

/**
 * 从 TOS 下载文本文件内容（用于转写 JSON 等）
 */
export async function getFromTos(objectKey: string): Promise<string> {
  const c = getClient();
  const config = loadConfig();
  const response = await c.getObjectV2({
    bucket: config.tos.bucket,
    key: objectKey,
  });
  const reader = response.data.content;
  const chunks: Buffer[] = [];
  for await (const chunk of reader) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

export function getPresignedAudioUrl(objectKey: string, expiresInSec: number = 3600): string {
  const c = getClient();
  const config = loadConfig();
  return c.getPreSignedUrl({
    bucket: config.tos.bucket,
    key: objectKey,
    method: 'GET',
    expires: expiresInSec,
  });
}

export async function listAllObjects(prefix?: string): Promise<{ key: string; size: number }[]> {
  const c = getClient();
  const config = loadConfig();
  const allContents: { key: string; size: number }[] = [];
  let marker: string | undefined;
  do {
    const params: any = { bucket: config.tos.bucket, maxKeys: 100 };
    if (prefix) params.prefix = prefix;
    if (marker) params.marker = marker;
    const r = await c.listObjects(params);
    const contents = r.data.Contents || [];
    for (const o of contents) {
      allContents.push({ key: o.Key, size: Number(o.Size) || 0 });
    }
    marker = r.data.IsTruncated ? contents[contents.length - 1]?.Key : undefined;
  } while (marker);
  return allContents;
}

export async function getObjectContent(objectKey: string): Promise<string> {
  const c = getClient();
  const config = loadConfig();
  const resp = await c.getObjectV2({ bucket: config.tos.bucket, key: objectKey });
  const bufs: Buffer[] = [];
  for await (const chunk of resp.data.content) {
    bufs.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(bufs).toString('utf-8');
}
