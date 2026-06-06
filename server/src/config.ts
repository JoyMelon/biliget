export interface TosConfig {
  region: string;
  endpoint: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface SpeechConfig {
  apiKey: string;
  resourceId: string;
  endpoint: string;
  transcribePrefix: string;
}

export interface AppConfig {
  audioBaseDir: string;
  tos: TosConfig;
  speech: SpeechConfig;
}

export function loadConfig(): AppConfig {
  const config: AppConfig = {
    audioBaseDir: process.env['AUDIO_BASE_DIR'] || 'J:\\TraeLibrary\\biliget\\audio',
    tos: {
      region: process.env['TOS_REGION'] || 'cn-beijing',
      endpoint: process.env['TOS_ENDPOINT'] || '',
      bucket: process.env['TOS_BUCKET'] || '',
      prefix: process.env['TOS_PREFIX'] || 'audio-bilibili',
      accessKeyId: process.env['TOS_ACCESS_KEY_ID'] || '',
      secretAccessKey: process.env['TOS_SECRET_ACCESS_KEY'] || '',
    },
    speech: {
      apiKey: process.env['SPEECH_API_KEY'] || '',
      resourceId: process.env['SPEECH_RESOURCE_ID'] || 'volc.seedasr.auc',
      endpoint: process.env['SPEECH_ENDPOINT'] || 'https://openspeech.bytedance.com/api/v3/auc/bigmodel',
      transcribePrefix: process.env['SPEECH_TRANSCRIBE_PREFIX'] || 'transcribe',
    },
  };
  return config;
}
