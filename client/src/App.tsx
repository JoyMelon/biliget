import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download, Cloud, Loader2, CheckCircle2, XCircle,
  Clock, Search, ArrowUpDown, RefreshCw, FileText,
  ChevronRight, Music, Circle,
} from 'lucide-react';
import { cn, formatTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';

interface TaskPhase {
  id: string;
  label: string;
  percent: number;
  message: string;
}

interface Task {
  id: string;
  url: string;
  title: string;
  status: 'parsing' | 'downloading' | 'converting' | 'uploading' | 'transcribing' | 'completed' | 'failed';
  phases: TaskPhase[];
  error?: string;
  createdAt: string;
}

const PHASE_ICONS: Record<string, React.FC<{ className?: string }>> = {
  parse: Search,
  download: ArrowUpDown,
  convert: RefreshCw,
  upload: Cloud,
  transcribe: FileText,
};

export function App() {
  const [url, setUrl] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tosStatus, setTosStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState('');
  const navigate = useNavigate();
  const heroRef = useRef<HTMLDivElement>(null);

  const fetchTasks = useCallback(async () => {
    try {
      const r = await fetch('/api/tasks');
      const d = await r.json();
      setTasks(d.tasks || []);
    } catch { /* */ }
  }, []);

  useEffect(() => {
    fetch('/api/tos-status').then(r => r.json()).then(d => {
      setTosStatus(d.bucket ? `${d.bucket}/${d.prefix}` : '');
    }).catch(() => {});
    fetchTasks();
    const timer = setInterval(fetchTasks, 1000);
    return () => clearInterval(timer);
  }, [fetchTasks]);

  // Glow cursor effect
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const onMove = (e: MouseEvent) => {
      const rect = el.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      el.style.setProperty('--mouse-x', `${x}%`);
      el.style.setProperty('--mouse-y', `${y}%`);
    };
    el.addEventListener('mousemove', onMove);
    return () => el.removeEventListener('mousemove', onMove);
  }, []);

  async function handleDownload() {
    if (!url.trim()) return;
    setSubmitting(true);
    setMsg('正在创建任务...');
    try {
      const res = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setMsg('任务已创建');
        setUrl('');
      } else {
        setMsg(data.error || '下载失败');
      }
    } catch (e: any) {
      setMsg(e.message);
    }
    setSubmitting(false);
  }

  const completedCount = tasks.filter(t => t.status === 'completed').length;

  return (
    <div className="min-h-screen bg-noise">
      <div className="bg-ambient" />

      {/* Glass Navbar */}
      <header className="sticky top-0 z-50 glass border-b border-border/40">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-[#0071e3] flex items-center justify-center shadow-sm">
              <Music className="w-4 h-4 text-white" />
            </div>
            <div>
              <span className="font-semibold text-[15px] tracking-tight">BiliGet</span>
              <span className="ml-2 text-[11px] text-muted-foreground">B站音频下载</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {tosStatus && (
              <Badge variant="info" className="text-[11px]">
                <Cloud className="w-3 h-3" />
                TOS
              </Badge>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10 space-y-8">
        {/* Hero Download Card — with glow cursor */}
        <div ref={heroRef} className="glow-cursor rounded-3xl">
          <Card className="relative overflow-hidden border-border/50 shadow-sm card-lift">
            {/* Shine accent bar */}
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#0071e3]/30 to-transparent" />

            <CardHeader className="pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[#0071e3]/10 flex items-center justify-center">
                  <Download className="w-5 h-5 text-[#0071e3]" />
                </div>
                <div>
                  <CardTitle className="text-lg tracking-tight">下载 B站 音频</CardTitle>
                  <p className="text-[13px] text-muted-foreground mt-0.5">
                    粘贴视频链接，自动提取音频 · 语音转写 · 云端同步
                  </p>
                </div>
              </div>
            </CardHeader>

            <CardContent className="relative z-[1]">
              <div className="flex gap-3">
                <Input
                  value={url}
                  onChange={e => setUrl(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleDownload()}
                  placeholder="https://www.bilibili.com/video/BV1xx411c7mD"
                  className="flex-1"
                />
                <Button
                  variant="primary"
                  size="lg"
                  onClick={handleDownload}
                  disabled={submitting || !url.trim()}
                  className="flex-shrink-0"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  下载
                </Button>
              </div>
              {msg && (
                <p className={cn(
                  'mt-3 text-[13px] transition-all duration-300',
                  msg.includes('失败') ? 'text-[#ff3b30]' : 'text-muted-foreground',
                )}>
                  {msg}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Task List */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-[15px] font-semibold tracking-tight">任务</h2>
              <span className="text-[13px] text-muted-foreground">
                {tasks.length} 项{tasks.length > 0 && ` · ${completedCount} 已完成`}
              </span>
            </div>
          </div>

          {tasks.length === 0 ? (
            <Card className="border-dashed border-border/50 bg-transparent">
              <CardContent className="py-16 text-center">
                <div className="w-12 h-12 rounded-2xl bg-secondary mx-auto mb-4 flex items-center justify-center">
                  <Music className="w-5 h-5 text-muted-foreground/30" />
                </div>
                <p className="text-[14px] text-muted-foreground">暂无下载任务</p>
                <p className="text-[12px] text-muted-foreground/50 mt-1">
                  在上方输入 B站 视频链接开始
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {tasks.map((task, idx) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  delay={idx < 6 ? idx : 6}
                  onClick={() => task.status === 'completed' && navigate(`/detail/${task.id}`)}
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function TaskItem({ task, onClick, delay }: { task: Task; onClick: () => void; delay: number }) {
  const isActive = !['completed', 'failed'].includes(task.status);
  const displayTitle = task.title || task.url.substring(0, 48);

  return (
    <Card
      onClick={onClick}
      className={cn(
        'animate-fade-up card-lift cursor-default',
        `stagger-${delay}`,
        task.status === 'completed' && 'cursor-pointer',
      )}
    >
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <StatusIcon status={task.status} />
            <span className="text-[14px] font-medium tracking-tight truncate">{displayTitle}</span>
          </div>
          <StatusBadge status={task.status} />
        </div>

        {/* Phase grid */}
        <div className="grid grid-cols-5 gap-2">
          {task.phases.map(phase => {
            const Icon = PHASE_ICONS[phase.id] || Circle;
            const done = phase.percent >= 100;
            const active = phase.percent > 0 && phase.percent < 100;
            return (
              <div key={phase.id} className="space-y-1.5">
                <div className="flex items-center gap-1">
                  <Icon className={cn(
                    'w-3 h-3 transition-colors duration-500',
                    done ? 'text-[#30d158]' : active ? 'text-[#0071e3]' : 'text-muted-foreground/30',
                  )} />
                  <span className={cn(
                    'text-[10px] font-medium transition-colors duration-500',
                    done ? 'text-[#30d158]' : active ? 'text-[#0071e3]' : 'text-muted-foreground/50',
                  )}>
                    {phase.percent}%
                  </span>
                </div>
                <Progress
                  value={phase.percent}
                  className={cn(
                    'h-1',
                    done ? '[&>div]:bg-[#30d158]' : task.status === 'failed' && !done ? '[&>div]:bg-[#ff3b30]' : '',
                  )}
                />
              </div>
            );
          })}
        </div>

        {/* Status text */}
        {isActive && (
          <p className="text-[11px] text-muted-foreground mt-2.5 truncate">
            {task.phases.find(p => p.percent > 0 && p.percent < 100)?.message || '处理中...'}
          </p>
        )}
        {task.error && (
          <p className="text-[11px] text-[#ff3b30] mt-2.5 truncate">{task.error}</p>
        )}

        <div className="flex items-center justify-between mt-2.5">
          <span className="text-[11px] text-muted-foreground/50">{formatTime(task.createdAt)}</span>
          {task.status === 'completed' && (
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/30" />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function StatusIcon({ status }: { status: string }) {
  if (['parsing', 'downloading', 'converting', 'uploading', 'transcribing'].includes(status)) {
    return <Loader2 className="w-4 h-4 text-[#0071e3] animate-spin flex-shrink-0" />;
  }
  if (status === 'completed') {
    return <CheckCircle2 className="w-4 h-4 text-[#30d158] flex-shrink-0" />;
  }
  return <XCircle className="w-4 h-4 text-[#ff3b30] flex-shrink-0" />;
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; variant: 'info' | 'success' | 'destructive' | 'secondary' }> = {
    parsing: { label: '解析中', variant: 'info' },
    downloading: { label: '下载中', variant: 'info' },
    converting: { label: '转换中', variant: 'info' },
    uploading: { label: '上传中', variant: 'info' },
    transcribing: { label: '转写中', variant: 'info' },
    completed: { label: '已完成', variant: 'success' },
    failed: { label: '失败', variant: 'destructive' },
  };
  const cfg = map[status] || { label: status, variant: 'secondary' as const };
  return (
    <Badge variant={cfg.variant} className="text-[10px] font-medium flex-shrink-0">
      {cfg.label}
    </Badge>
  );
}
