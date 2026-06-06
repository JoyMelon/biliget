const BVID_REGEX = /\bBV\w{10}\b/;

const BILIBILI_INFO_API = 'https://api.bilibili.com/x/player/pagelist';
const BILIBILI_DOWNLOAD_API = 'https://api.bilibili.com/x/player/playurl?qn=80&fnval=4048&fourk=1&try_look=1';

export interface VideoInfo {
  bvid: string;
  title: string;
  videoUrl: string;
  audioUrl: string;
}

export function extractBvid(url: string): string | null {
  const match = url.match(BVID_REGEX);
  return match ? match[0] : null;
}

async function getVideoInfo(bvid: string): Promise<{ cid: number; title: string }> {
  const url = `${BILIBILI_INFO_API}?bvid=${bvid}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      'Referer': `https://www.bilibili.com/video/${bvid}`,
    },
  });

  if (!response.ok) {
    throw new Error(`获取视频信息失败: HTTP ${response.status}`);
  }

  const json = await response.json() as any;
  const data = json?.data?.[0];
  if (!data?.cid) {
    throw new Error('解析视频信息失败: 缺少 cid');
  }

  return {
    cid: data.cid as number,
    title: (data.part as string) || 'downloaded_video',
  };
}

export async function getDownloadUrls(bvid: string): Promise<VideoInfo> {
  const { cid, title } = await getVideoInfo(bvid);

  const url = `${BILIBILI_DOWNLOAD_API}&bvid=${bvid}&cid=${cid}`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      'Referer': `https://www.bilibili.com/video/${bvid}`,
      'Origin': 'https://www.bilibili.com',
    },
  });

  if (!response.ok) {
    throw new Error(`获取下载链接失败: HTTP ${response.status}`);
  }

  const json = await response.json() as any;
  const dashData = json?.data?.dash;

  if (!dashData?.audio?.[0]?.baseUrl) {
    throw new Error('解析下载链接失败: 缺少音频地址');
  }

  return {
    bvid,
    title,
    videoUrl: dashData.video?.[0]?.baseUrl || '',
    audioUrl: dashData.audio[0].baseUrl as string,
  };
}
