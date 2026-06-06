import { randomUUID } from 'crypto';
import { loadConfig, SpeechConfig } from './config.js';
import { uploadTextToTos } from './tos.js';

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_COUNT = 200;

interface SubmitResponse {
  audio_info?: { duration: number };
  result?: {
    text: string;
    utterances?: {
      text: string;
      start_time: number;
      end_time: number;
      words?: { text: string; start_time: number; end_time: number }[];
      definite?: boolean;
      additions?: {
        speaker?: string;
        lid_lang?: string;
      };
    }[];
    additions?: {
      duration?: string;
      lid_lang?: string;
    };
  };
}

function getSpeechHeaders(taskId: string): Record<string, string> {
  const config = loadConfig();
  return {
    'Content-Type': 'application/json',
    'X-Api-Key': config.speech.apiKey,
    'X-Api-Resource-Id': config.speech.resourceId,
    'X-Api-Request-Id': taskId,
  };
}

export async function submitTranscribeJob(
  audioUrl: string,
  onProgress?: (msg: string) => void,
): Promise<string> {
  const config = loadConfig();
  const taskId = randomUUID();

  onProgress?.(`提交豆包语音转写任务: ${taskId}...`);

  const body = {
    audio: {
      format: 'mp3',
      url: audioUrl,
    },
    request: {
      model_name: 'bigmodel',
      enable_itn: true,
      enable_punc: true,
      enable_ddc: true,
      show_utterances: true,
      enable_speaker_info: true,
      enable_lid: true,
    },
  };

  const response = await fetch(`${config.speech.endpoint}/submit`, {
    method: 'POST',
    headers: getSpeechHeaders(taskId),
    body: JSON.stringify(body),
  });

  const statusCode = response.headers.get('X-Api-Status-Code');
  const message = response.headers.get('X-Api-Message');

  if (statusCode !== '20000000') {
    throw new Error(`提交转写任务失败: [${statusCode}] ${message}`);
  }

  onProgress?.(`转写任务已提交, ID: ${taskId}`);
  return taskId;
}

export async function pollTranscribeResult(
  taskId: string,
  onProgress?: (msg: string) => void,
): Promise<SubmitResponse> {
  const config = loadConfig();
  const queryUrl = `${config.speech.endpoint}/query`;

  for (let i = 0; i < MAX_POLL_COUNT; i++) {
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));

    const response = await fetch(queryUrl, {
      method: 'POST',
      headers: getSpeechHeaders(taskId),
      body: '{}',
    });

    const statusCode = response.headers.get('X-Api-Status-Code');

    if (statusCode === '20000000') {
      const body = await response.text();
      if (!body) {
        onProgress?.('转写完成但结果为空');
        return {};
      }
      const result: SubmitResponse = JSON.parse(body);
      onProgress?.(`转写完成, 文本长度: ${result.result?.text?.length || 0} 字`);

      if (result.result?.utterances) {
        onProgress?.(`共识别 ${result.result.utterances.length} 个分句`);
      }

      return result;
    }

    if (statusCode === '20000001' || statusCode === '20000002') {
      if (i % 5 === 0) {
        onProgress?.(`转写处理中... (已等待 ${Math.round((i + 1) * POLL_INTERVAL_MS / 1000)}s)`);
      }
      continue;
    }

    if (statusCode === '20000003') {
      onProgress?.('⚠️ 未检测到人声(静音音频)');
      return {};
    }

    throw new Error(`转写查询失败: [${statusCode}] ${response.headers.get('X-Api-Message') || ''}`);
  }

  throw new Error(`转写超时, 已等待 ${MAX_POLL_COUNT * POLL_INTERVAL_MS / 1000}s`);
}

export interface TranscribeResult {
  success: boolean;
  text: string;
  fullJson: SubmitResponse;
  taskId: string;
  tosKey?: string;
  tosUrl?: string;
  localPath?: string;
  utteranceCount: number;
  duration?: number;
}

export async function transcribeAudio(
  audioTosUrl: string,
  localOutputDir: string,
  audioFileName: string,
  onProgress?: (msg: string) => void,
): Promise<TranscribeResult> {
  const taskId = await submitTranscribeJob(audioTosUrl, onProgress);
  const result = await pollTranscribeResult(taskId, onProgress);

  const text = result.result?.text || '';
  const utteranceCount = result.result?.utterances?.length || 0;
  const duration = result.audio_info?.duration;
  const detectedLang = result.result?.additions?.lid_lang || '';

  const baseName = audioFileName.replace(/\.(mp3|wav|m4a|ogg)$/, '');
  const jsonName = `${baseName}_transcript.json`;
  const txtName = `${baseName}_transcript.txt`;

  const fs = await import('fs');
  const path = await import('path');

  // Format text: include speaker, time range, and language for each utterance
  let txtContent = '';
  if (detectedLang) {
    txtContent += `# 检测语言: ${detectedLang}\n\n`;
  }
  const utterances = result.result?.utterances || [];
  if (utterances.length > 0) {
    for (const u of utterances) {
      const speaker = u.additions?.speaker ? `speaker_${u.additions.speaker}` : 'unknown';
      const start = (u.start_time / 1000).toFixed(1);
      const end = (u.end_time / 1000).toFixed(1);
      const langTag = u.additions?.lid_lang ? ` [${u.additions.lid_lang}]` : '';
      txtContent += `[${speaker}] ${start}s-${end}s${langTag}: ${u.text}\n`;
    }
  } else {
    txtContent = text;
  }
  txtContent += `\n# 全文:\n${text}\n`;

  const jsonContent = JSON.stringify(result, null, 2);

  if (!fs.existsSync(localOutputDir)) {
    fs.mkdirSync(localOutputDir, { recursive: true });
  }

  fs.writeFileSync(path.join(localOutputDir, jsonName), jsonContent, 'utf-8');
  fs.writeFileSync(path.join(localOutputDir, txtName), txtContent, 'utf-8');

  onProgress?.(`转写结果已保存到本地: ${localOutputDir}`);

  const transcriptResult: TranscribeResult = {
    success: true,
    text,
    fullJson: result,
    taskId,
    utteranceCount,
    duration,
    localPath: localOutputDir,
  };

  const config = loadConfig();
  const dateDirName = path.basename(localOutputDir);

  try {
    const tosJsonKey = `${config.speech.transcribePrefix}/${dateDirName}/${jsonName}`;
    const tosTxtKey = `${config.speech.transcribePrefix}/${dateDirName}/${txtName}`;

    onProgress?.(`正在上传转写结果到 TOS...`);
    await uploadTextToTos(tosJsonKey, jsonContent, 'application/json');
    await uploadTextToTos(tosTxtKey, txtContent, 'text/plain');

    transcriptResult.tosKey = tosJsonKey;
    transcriptResult.tosUrl = `https://${config.tos.bucket}.${config.tos.endpoint}/${tosJsonKey}`;
    onProgress?.(`转写结果已同步到 TOS: ${transcriptResult.tosUrl}`);
  } catch (err: any) {
    onProgress?.(`⚠️ 转写结果 TOS 上传失败: ${err.message}`);
  }

  return transcriptResult;
}
