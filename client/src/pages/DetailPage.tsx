import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft, Play, Pause, Clock, User, Globe, FileText,
  Loader2, Volume2, Gauge,
} from 'lucide-react';
import { cn, formatDuration, formatMs } from '@/lib/utils';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface Utterance {
  text: string;
  start_time: number;
  end_time: number;
  additions?: { speaker?: string; lid_lang?: string; };
}

interface TranscriptData {
  text: string;
  success: boolean;
  taskId: string;
  fullJson: {
    audio_info?: { duration: number };
    result?: {
      text: string;
      utterances?: Utterance[];
      additions?: { lid_lang?: string; duration?: string };
    };
  };
}

interface TaskDetail {
  id: string;
  title: string;
  status: string;
  result?: {
    title: string;
    dateDirName: string;
    fileName: string;
    transcript?: TranscriptData;
  };
}

const SPEAKER_CLASSES = [
  { text: 'text-[#0071e3]', bg: 'bg-[#0071e3]/8', dot: 'bg-[#0071e3]', border: 'border-[#0071e3]/40' },
  { text: 'text-[#ff9f0a]', bg: 'bg-[#ff9f0a]/8', dot: 'bg-[#ff9f0a]', border: 'border-[#ff9f0a]/40' },
  { text: 'text-[#30d158]', bg: 'bg-[#30d158]/8', dot: 'bg-[#30d158]', border: 'border-[#30d158]/40' },
  { text: 'text-[#ff375f]', bg: 'bg-[#ff375f]/8', dot: 'bg-[#ff375f]', border: 'border-[#ff375f]/40' },
  { text: 'text-[#af52de]', bg: 'bg-[#af52de]/8', dot: 'bg-[#af52de]', border: 'border-[#af52de]/40' },
];

export function DetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);

  const speeds = [1, 1.25, 1.5, 2];

  useEffect(() => {
    fetch(`/api/tasks/${taskId}`)
      .then(r => r.ok ? r.json() : Promise.reject(new Error('任务不存在')))
      .then(setTask)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [taskId]);

  const utterances: Utterance[] = task?.result?.transcript?.fullJson?.result?.utterances || [];
  const fullText = task?.result?.transcript?.fullJson?.result?.text || '';
  const audioDuration = task?.result?.transcript?.fullJson?.audio_info?.duration || 0;
  const speakers = [...new Set(utterances.map(u => u.additions?.speaker || '0'))].sort();
  const lang = task?.result?.transcript?.fullJson?.result?.additions?.lid_lang || '';
  const audioUrl = task?.result ? `/api/audio/${task.result.dateDirName}/${task.result.fileName}` : '';

  // Wave bars
  const waveBars = Array.from({ length: 70 }, () => 8 + Math.random() * 40);

  const onTimeUpdate = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    setCurrentTime(a.currentTime);
    const curMs = a.currentTime * 1000;
    const idx = utterances.findIndex(u => curMs >= u.start_time);
    setHighlightIdx(idx >= 0 ? idx : -1);
  }, [utterances]);

  useEffect(() => {
    if (highlightIdx < 0 || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [highlightIdx]);

  const togglePlay = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) { a.play(); setPlaying(true); }
    else { a.pause(); setPlaying(false); }
  };

  const seekTo = (ms: number) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = ms / 1000;
    if (a.paused) { a.play(); setPlaying(true); }
  };

  const cycleSpeed = () => {
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#0071e3] animate-spin" />
      </div>
    );
  }

  if (error || !task) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="p-8 text-center max-w-sm">
          <p className="text-[#ff3b30] text-[15px]">{error || '任务不存在'}</p>
          <Link to="/" className="mt-4 inline-block">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="w-4 h-4" /> 返回首页
            </Button>
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-noise">
      <div className="bg-ambient" />

      {/* Glass Navbar */}
      <header className="sticky top-0 z-50 glass border-b border-border/40">
        <div className="max-w-4xl mx-auto px-6 h-14 flex items-center gap-4">
          <Link to="/" className="flex-shrink-0">
            <Button variant="ghost" size="icon" className="h-9 w-9 rounded-xl">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-[14px] font-semibold tracking-tight truncate">
              {task.result?.title || '未命名'}
            </h1>
            <p className="text-[11px] text-muted-foreground truncate">{task.result?.fileName}</p>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        {/* Meta Chips */}
        <div className="flex flex-wrap gap-2 animate-fade-up">
          {audioDuration > 0 && (
            <Badge variant="secondary" className="text-[12px]">
              <Clock className="w-3 h-3" /> {formatDuration(audioDuration)}
            </Badge>
          )}
          <Badge variant="secondary" className="text-[12px]">
            <FileText className="w-3 h-3" /> {utterances.length} 句
          </Badge>
          <Badge variant="secondary" className="text-[12px]">
            <User className="w-3 h-3" /> {speakers.length} 人
          </Badge>
          {lang && (
            <Badge variant="secondary" className="text-[12px]">
              <Globe className="w-3 h-3" /> {lang}
            </Badge>
          )}
        </div>

        {/* Audio Player Card */}
        {audioUrl && (
          <Card className="animate-fade-up stagger-1 overflow-hidden card-lift">
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#0071e3]/30 to-transparent" />

            <audio
              ref={audioRef}
              src={audioUrl}
              preload="auto"
              onLoadedMetadata={() => setDuration(audioRef.current?.duration || 0)}
              onTimeUpdate={onTimeUpdate}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => { setPlaying(false); setCurrentTime(0); setHighlightIdx(-1); }}
            />

            <CardContent className="p-6">
              {/* Waveform */}
              <div className="flex items-end gap-[1px] h-10 mb-5">
                {waveBars.map((h, i) => {
                  const playedRatio = duration ? currentTime / duration : 0;
                  return (
                    <div key={i} className={cn(
                      'flex-1 rounded-[1px] transition-all duration-150',
                      i / waveBars.length < playedRatio
                        ? 'bg-[#0071e3]'
                        : 'bg-secondary',
                    )} style={{ height: `${h}px` }} />
                  );
                })}
              </div>

              {/* Controls */}
              <div className="flex items-center gap-4">
                <button
                  onClick={togglePlay}
                  className="w-11 h-11 rounded-full bg-[#0071e3] text-white flex items-center justify-center
                             hover:bg-[#0077ED] active:scale-95 transition-all duration-200 flex-shrink-0 shadow-md"
                >
                  {playing
                    ? <Pause className="w-[18px] h-[18px]" />
                    : <Play className="w-[18px] h-[18px] ml-0.5" />
                  }
                </button>

                <div className="flex-1 flex items-center gap-3">
                  <span className="text-xs font-medium font-mono text-foreground w-12 text-right tabular-nums">
                    {formatDuration(currentTime * 1000)}
                  </span>
                  <div
                    className="flex-1 h-[5px] rounded-full bg-secondary cursor-pointer relative group transition-all"
                    onClick={e => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pct = (e.clientX - rect.left) / rect.width;
                      if (audioRef.current && duration) audioRef.current.currentTime = pct * duration;
                    }}
                  >
                    <div
                      className="h-full rounded-full bg-[#0071e3] relative transition-[width] duration-100"
                      style={{ width: `${duration ? (currentTime / duration) * 100 : 0}%` }}
                    >
                      <div className="absolute -right-[5px] -top-[3px] w-[11px] h-[11px] rounded-full bg-[#0071e3]
                                    opacity-0 group-hover:opacity-100 transition-opacity shadow-sm" />
                    </div>
                  </div>
                  <span className="text-xs font-medium font-mono text-muted-foreground w-12 tabular-nums">
                    {formatDuration(duration * 1000)}
                  </span>
                </div>

                <Button variant="ghost" size="sm" onClick={cycleSpeed} className="text-xs gap-1">
                  <Gauge className="w-3 h-3" /> {speed}×
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Speaker Filter Chips */}
        {speakers.length > 0 && (
          <div className="flex gap-2 flex-wrap animate-fade-up stagger-2">
            {speakers.map((spk) => {
              const cls = SPEAKER_CLASSES[Number(spk) % SPEAKER_CLASSES.length];
              return (
                <button
                  key={spk}
                  onClick={() => {
                    const el = document.querySelector(`[data-speaker="${spk}"]`);
                    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className={cn(
                    'inline-flex items-center gap-2 text-[12px] px-3 py-1.5 rounded-full transition-all duration-300',
                    'border border-border hover:bg-accent active:scale-95',
                  )}
                >
                  <span className={cn('w-2 h-2 rounded-full', cls.dot)} />
                  说话人 {Number(spk) + 1}
                </button>
              );
            })}
          </div>
        )}

        {/* Transcript Card */}
        <Card className="animate-fade-up stagger-3 overflow-hidden card-lift">
          <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-border/30 to-transparent" />

          <CardHeader className="border-b border-border/40 pb-3.5">
            <div className="flex items-center justify-between">
              <CardTitle className="text-[15px] tracking-tight">转写文本</CardTitle>
              <CardDescription>{utterances.length} 个段落</CardDescription>
            </div>
          </CardHeader>

          <CardContent className="p-0" ref={listRef}>
            {utterances.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <p className="text-muted-foreground text-sm">无分句数据</p>
                {fullText && (
                  <p className="text-[15px] text-foreground/80 mt-4 leading-relaxed max-w-lg mx-auto">
                    {fullText}
                  </p>
                )}
              </div>
            ) : (
              utterances.map((u, idx) => {
                const spk = u.additions?.speaker || '0';
                const cls = SPEAKER_CLASSES[Number(spk) % SPEAKER_CLASSES.length];
                const isActive = idx === highlightIdx;

                return (
                  <div
                    key={idx}
                    data-idx={idx}
                    data-speaker={spk}
                    onClick={() => seekTo(u.start_time)}
                    className={cn(
                      'flex gap-4 px-6 py-4 cursor-pointer transition-all duration-300 ease-out',
                      'border-l-[3px]',
                      isActive
                        ? `${cls.bg} border-l-[#0071e3]`
                        : 'border-l-transparent hover:bg-accent/50',
                    )}
                  >
                    {/* Timestamp */}
                    <span className="text-[11px] font-mono font-medium text-muted-foreground w-10 text-right flex-shrink-0 pt-0.5 tabular-nums">
                      {formatMs(u.start_time)}
                    </span>

                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      <span className={cn('text-[11px] font-bold tracking-tight', cls.text)}>
                        说话人 {Number(spk) + 1}
                      </span>
                      <p className="text-[15px] leading-7 text-foreground/85 mt-0.5 tracking-[0.01em]">
                        {u.text}
                      </p>
                      {u.additions?.lid_lang && (
                        <span className="inline-block mt-1.5 text-[10px] px-1.5 py-px rounded-md bg-secondary text-muted-foreground">
                          {u.additions.lid_lang}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
