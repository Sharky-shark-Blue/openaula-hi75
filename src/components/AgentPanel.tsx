import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Power,
  Gauge,
  Lightbulb,
  Palette,
  Play,
  Server,
  WifiOff,
  Info,
  Keyboard,
  RefreshCw,
} from 'lucide-react';
import { t, useLang } from '../i18n';

// ---------------------------------------------------------------------------
// Daemon API types
// ---------------------------------------------------------------------------

const DEFAULT_API_BASE = 'http://127.0.0.1:7575';
const API_BASE_KEY = 'openaula.agentApiBase';

type AgentStatus = 'idle' | 'thinking' | 'tool' | 'waiting' | 'done' | 'error';
type PreviewStatus = Exclude<AgentStatus, 'idle'>;
type ColorKey = AgentStatus | 'progress';

interface AgentState {
  online: boolean;
  status: AgentStatus;
  done: number;
  total: number;
  level: number;
  level_name: string;
  mode: 'effort' | 'volume';
  agent: string;
  hid_connected: boolean;
  hooks: { claude: boolean; codex: boolean };
}

interface AgentConfig {
  enabled: boolean;
  knob_effort: boolean;
  knob_press_toggle: boolean;
  wiggle_focus: boolean;
  wiggle_sensitivity: number;
  lighting: boolean;
  progress_bar: boolean;
  effort_leds: boolean;
  status_colors: boolean;
  mode_indicator: boolean;
  agent_claude: boolean;
  agent_codex_desktop: boolean;
  agent_codex_cli?: boolean;
  cli_shortcut_up?: string;
  cli_shortcut_down?: string;
  codex_shortcut_up: string;
  codex_shortcut_down: string;
  brightness: number;
  done_timeout: number;
  colors: Record<ColorKey, string>;
}

type BoolKey = {
  [K in keyof AgentConfig]-?: AgentConfig[K] extends boolean ? K : never;
}[keyof AgentConfig];

const STATUSES: AgentStatus[] = ['idle', 'thinking', 'tool', 'waiting', 'done', 'error'];
const PREVIEW_STATUSES: PreviewStatus[] = ['thinking', 'tool', 'waiting', 'done', 'error'];
const COLOR_KEYS: ColorKey[] = [...STATUSES, 'progress'];

const FALLBACK_COLORS: Record<ColorKey, string> = {
  idle: '#3f3f46',
  thinking: '#3b82f6',
  tool: '#a855f7',
  waiting: '#f59e0b',
  done: '#22c55e',
  error: '#ef4444',
  progress: '#06b6d4',
};

const statusLabel = (s: ColorKey): string => {
  switch (s) {
    case 'idle': return t('空闲', 'Idle');
    case 'thinking': return t('思考中', 'Thinking');
    case 'tool': return t('调用工具', 'Using tool');
    case 'waiting': return t('等待确认', 'Waiting');
    case 'done': return t('完成', 'Done');
    case 'error': return t('出错', 'Error');
    case 'progress': return t('进度条', 'Progress');
  }
};

function loadApiBase(): string {
  try {
    return localStorage.getItem(API_BASE_KEY) || DEFAULT_API_BASE;
  } catch {
    return DEFAULT_API_BASE;
  }
}

function joinUrl(base: string, path: string): string {
  return base.trim().replace(/\/+$/, '') + path;
}

async function apiFetch<T>(base: string, path: string, body?: unknown, timeoutMs = 3000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(joinUrl(base, path), {
      method: body === undefined ? 'GET' : 'POST',
      mode: 'cors',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Small UI pieces (match RgbControlPanel look)
// ---------------------------------------------------------------------------

const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }> = ({
  checked,
  onChange,
  disabled,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => !disabled && onChange(!checked)}
    disabled={disabled}
    className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 ${
      disabled ? 'bg-zinc-800 opacity-50 cursor-not-allowed' : checked ? 'bg-cyan-500' : 'bg-zinc-800'
    }`}
  >
    <div
      className={`w-5 h-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`}
    />
  </button>
);

const Row: React.FC<{ title: string; desc?: string; children: React.ReactNode; dim?: boolean }> = ({
  title,
  desc,
  children,
  dim,
}) => (
  <div className={`flex items-center justify-between gap-4 py-3 border-t border-[#1c1c1c] first:border-t-0 first:pt-0 ${dim ? 'opacity-50' : ''}`}>
    <div className="min-w-0">
      <span className="text-xs font-semibold text-zinc-200 block">{title}</span>
      {desc && <span className="text-[10px] text-zinc-500 block leading-snug">{desc}</span>}
    </div>
    <div className="flex items-center gap-2 shrink-0">{children}</div>
  </div>
);

const Card: React.FC<{ icon: React.ElementType; iconClass: string; title: string; children: React.ReactNode }> = ({
  icon: Icon,
  iconClass,
  title,
  children,
}) => (
  <div className="bg-[#101010] border border-[#222222] rounded-2xl p-5 space-y-4">
    <div className="flex items-center gap-2 pb-2 border-b border-[#1c1c1c]">
      <Icon className={`w-4 h-4 ${iconClass}`} />
      <h3 className="text-sm font-bold text-white">{title}</h3>
    </div>
    <div>{children}</div>
  </div>
);

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export const AgentPanel: React.FC = () => {
  useLang();
  const [apiBase, setApiBase] = useState<string>(loadApiBase);
  const [apiDraft, setApiDraft] = useState<string>(apiBase);
  const [state, setState] = useState<AgentState | null>(null);
  const [online, setOnline] = useState(false);
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [hookBusy, setHookBusy] = useState<'claude' | 'codex' | null>(null);
  const [shortcutDraft, setShortcutDraft] = useState({ up: '', down: '' });

  const configRef = useRef<AgentConfig | null>(null);
  configRef.current = config;
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Debounced saves (sliders / color pickers): pending partial + snapshot to revert to.
  const pendingPatch = useRef<Partial<AgentConfig>>({});
  const pendingSnapshot = useRef<AgentConfig | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((ok: boolean, text: string) => {
    setNotice({ ok, text });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3500);
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await apiFetch<AgentConfig>(apiBase, '/api/config');
      setConfig(cfg);
      setShortcutDraft({ up: cfg.codex_shortcut_up ?? '', down: cfg.codex_shortcut_down ?? '' });
    } catch {
      /* state polling reports offline */
    }
  }, [apiBase]);

  // Poll /api/state every second.
  useEffect(() => {
    let alive = true;
    let wasOnline = false;
    const tick = async () => {
      try {
        const s = await apiFetch<AgentState>(apiBase, '/api/state', undefined, 900);
        if (!alive) return;
        setState(s);
        setOnline(true);
        if (!wasOnline) {
          wasOnline = true;
          loadConfig();
        }
      } catch {
        if (!alive) return;
        wasOnline = false;
        setOnline(false);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [apiBase, loadConfig]);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    },
    [],
  );

  // Optimistic save, reverting to `snapshot` on failure.
  const postPatch = useCallback(
    async (patch: Partial<AgentConfig>, snapshot: AgentConfig) => {
      try {
        const full = await apiFetch<AgentConfig>(apiBase, '/api/config', patch);
        // Only adopt the server copy if no newer edit is waiting to be sent.
        if (Object.keys(pendingPatch.current).length === 0 && full && typeof full === 'object' && 'enabled' in full) {
          setConfig(full);
        }
      } catch (e) {
        setConfig(snapshot);
        setShortcutDraft({ up: snapshot.codex_shortcut_up ?? '', down: snapshot.codex_shortcut_down ?? '' });
        flash(false, t(`保存失败：${(e as Error).message}`, `Save failed: ${(e as Error).message}`));
      }
    },
    [apiBase, flash],
  );

  const save = useCallback(
    (patch: Partial<AgentConfig>) => {
      const prev = configRef.current;
      if (!prev) return;
      setConfig({ ...prev, ...patch });
      postPatch(patch, prev);
    },
    [postPatch],
  );

  const saveDebounced = useCallback(
    (patch: Partial<AgentConfig>) => {
      const prev = configRef.current;
      if (!prev) return;
      if (!pendingSnapshot.current) pendingSnapshot.current = prev;
      pendingPatch.current = { ...pendingPatch.current, ...patch };
      setConfig({ ...prev, ...patch });
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        const p = pendingPatch.current;
        const snap = pendingSnapshot.current!;
        pendingPatch.current = {};
        pendingSnapshot.current = null;
        postPatch(p, snap);
      }, 350);
    },
    [postPatch],
  );

  const toggle = (key: BoolKey) => (v: boolean) => save({ [key]: v } as Partial<AgentConfig>);

  const setLevel = async (level: number) => {
    const prev = state;
    if (prev) setState({ ...prev, level });
    try {
      await apiFetch(apiBase, '/api/level', { level });
    } catch (e) {
      if (prev) setState(prev);
      flash(false, t(`设置强度失败：${(e as Error).message}`, `Failed to set level: ${(e as Error).message}`));
    }
  };

  const preview = async (status: PreviewStatus) => {
    const body: { status: PreviewStatus; done?: number; total?: number } = { status };
    if (status === 'tool' || status === 'thinking') {
      body.done = 3;
      body.total = 8;
    }
    try {
      await apiFetch(apiBase, '/api/test', body);
      flash(true, t(`正在预览：${statusLabel(status)}`, `Previewing: ${statusLabel(status)}`));
    } catch (e) {
      flash(false, t(`预览失败：${(e as Error).message}`, `Preview failed: ${(e as Error).message}`));
    }
  };

  const setHooks = async (agent: 'claude' | 'codex', install: boolean) => {
    setHookBusy(agent);
    try {
      const r = await apiFetch<{ ok: boolean; message?: string }>(apiBase, '/api/hooks', { agent, install }, 10000);
      flash(
        !!r.ok,
        r.message ||
          (r.ok
            ? install ? t('钩子已安装', 'Hooks installed') : t('钩子已卸载', 'Hooks removed')
            : t('操作失败', 'Operation failed')),
      );
      if (r.ok && state) setState({ ...state, hooks: { ...state.hooks, [agent]: install } });
    } catch (e) {
      flash(false, t(`钩子操作失败：${(e as Error).message}`, `Hook operation failed: ${(e as Error).message}`));
    } finally {
      setHookBusy(null);
    }
  };

  const commitApiBase = () => {
    const v = apiDraft.trim() || DEFAULT_API_BASE;
    setApiDraft(v);
    if (v === apiBase) return;
    try { localStorage.setItem(API_BASE_KEY, v); } catch {}
    setConfig(null);
    setState(null);
    setOnline(false);
    setApiBase(v);
  };

  const commitShortcut = (which: 'up' | 'down') => {
    if (!config) return;
    const key = which === 'up' ? 'codex_shortcut_up' : 'codex_shortcut_down';
    const v = shortcutDraft[which].trim();
    if (v === config[key]) return;
    save({ [key]: v } as Partial<AgentConfig>);
  };

  const colors: Record<ColorKey, string> = { ...FALLBACK_COLORS, ...(config?.colors ?? {}) };
  const disabled = !online || !config;
  const masterOff = !!config && !config.enabled;
  const lightingOff = !!config && !config.lighting;
  const status: AgentStatus = state?.status ?? 'idle';
  const progressPct = state && state.total > 0 ? Math.min(100, Math.round((state.done / state.total) * 100)) : 0;

  const hookButton = (agent: 'claude' | 'codex') => {
    const installed = !!state?.hooks?.[agent];
    return (
      <button
        type="button"
        disabled={!online || hookBusy !== null}
        onClick={() => setHooks(agent, !installed)}
        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono transition-all border disabled:opacity-40 disabled:cursor-not-allowed ${
          installed
            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30'
            : 'bg-[#181818] text-zinc-300 border-[#2a2a2a] hover:text-white hover:bg-[#222222]'
        }`}
        title={installed ? t('点击卸载钩子', 'Click to uninstall hooks') : t('点击安装钩子', 'Click to install hooks')}
      >
        {hookBusy === agent
          ? t('处理中…', 'Working…')
          : installed
          ? t('钩子已安装 · 卸载', 'Hooks on · Uninstall')
          : t('安装钩子', 'Install hooks')}
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header / status card */}
      <div className="bg-[#0e0e0e] border border-[#222222] rounded-2xl p-6 relative overflow-hidden shadow-xl">
        <div
          className="absolute -top-24 -right-24 w-80 h-80 rounded-full blur-[90px] opacity-25 pointer-events-none transition-all duration-700"
          style={{ backgroundColor: online ? colors[status] : '#3f3f46' }}
        />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-cyan-400" />
                <h2 className="text-xl font-bold text-white tracking-tight">{'Vibe Coding'}</h2>
                <span
                  className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded-full border ${
                    online
                      ? 'bg-emerald-950/70 border-emerald-800/60 text-emerald-300'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                  }`}
                >
                  {online ? t('守护进程在线', 'Daemon online') : t('守护进程离线', 'Daemon offline')}
                </span>
                {online && state && (
                  <span
                    className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded-full border ${
                      state.hid_connected
                        ? 'bg-cyan-950/70 border-cyan-800/60 text-cyan-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                    }`}
                  >
                    {state.hid_connected ? t('键盘已连接', 'Keyboard linked') : t('键盘未连接', 'Keyboard not found')}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-400 max-w-xl">
                {t(
                  '让键盘实时显示 Codex 桌面端 / Codex CLI 的工作状态，并用旋钮调节思考强度。',
                  'Show Codex Desktop / Codex CLI activity on the keyboard in real time, and use the knob to adjust reasoning effort.',
                )}
              </p>
            </div>

            {/* API base */}
            <div className="flex items-center gap-2 self-start md:self-auto">
              <Server className="w-3.5 h-3.5 text-zinc-500" />
              <input
                value={apiDraft}
                onChange={(e) => setApiDraft(e.target.value)}
                onBlur={commitApiBase}
                onKeyDown={(e) => e.key === 'Enter' && commitApiBase()}
                spellCheck={false}
                className="w-56 bg-[#141414] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-cyan-600"
                title={t('守护进程地址', 'Daemon address')}
              />
              <button
                type="button"
                onClick={() => { commitApiBase(); loadConfig(); }}
                title={t('重新加载配置', 'Reload config')}
                className="p-2 rounded-lg bg-[#141414] hover:bg-[#1a1a1a] border border-[#2a2a2a] text-zinc-400 hover:text-white transition-all"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {online && state && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[#1a1a1a]">
              {/* Status */}
              <div className="bg-[#141414] border border-[#2a2a2a] rounded-xl px-4 py-3 space-y-1">
                <div className="text-[10px] text-zinc-500 font-mono uppercase tracking-wider">
                  {t('当前状态', 'Status')}
                </div>
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-3 h-3 rounded-full shadow-[0_0_8px_currentColor] transition-colors ${
                      status === 'thinking' || status === 'tool' ? 'animate-pulse' : ''
                    }`}
                    style={{ color: colors[status], backgroundColor: colors[status] }}
                  />
                  <span className="text-sm font-semibold text-zinc-100">{statusLabel(status)}</span>
                  {state.agent && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                      {state.agent}
                    </span>
                  )}
                </div>
              </div>

              {/* Progress */}
              <div className="bg-[#141414] border border-[#2a2a2a] rounded-xl px-4 py-3 space-y-2">
                <div className="flex justify-between text-[10px] font-mono uppercase tracking-wider">
                  <span className="text-zinc-500">{t('任务进度', 'Progress')}</span>
                  <span className="text-cyan-400 font-semibold">
                    {state.total > 0 ? `${state.done} / ${state.total}` : '—'}
                  </span>
                </div>
                <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${progressPct}%`, backgroundColor: colors.progress }}
                  />
                </div>
              </div>

              {/* Effort level */}
              <div className="bg-[#141414] border border-[#2a2a2a] rounded-xl px-4 py-3 space-y-2">
                <div className="flex justify-between text-[10px] font-mono uppercase tracking-wider">
                  <span className="text-zinc-500">{t('思考强度', 'Effort')}</span>
                  <span className="text-cyan-400 font-semibold normal-case">
                    {state.level_name}
                    <span className="text-zinc-500 ml-2">
                      {t('旋钮：', 'Knob: ')}
                      {state.mode === 'volume' ? t('音量', 'Volume') : t('强度', 'Effort')}
                    </span>
                  </span>
                </div>
                <div className="flex gap-1.5">
                  {[0, 1, 2, 3, 4].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setLevel(lv)}
                      title={t(`设为 ${lv + 1} 档`, `Set level ${lv + 1}`)}
                      className={`flex-1 h-3 rounded transition-all ${
                        lv <= state.level
                          ? 'bg-cyan-400 shadow-[0_0_6px_#06b6d4] hover:bg-cyan-300'
                          : 'bg-zinc-800 hover:bg-zinc-700'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`text-xs font-mono px-4 py-2.5 rounded-xl border ${
            notice.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Offline help */}
      {!online && (
        <div className="bg-[#101010] border border-[#222222] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white">{t('未连接到本地守护进程', 'Local daemon not reachable')}</h3>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {t('请在电脑上运行 ', 'Run ')}
            <code className="font-mono text-cyan-300 bg-[#141414] border border-[#2a2a2a] rounded px-1.5 py-0.5">
              ~/hi75-agent/start.bat
            </code>
            {t('，启动后本页面会自动连接（地址：', ' on this computer; this page connects automatically once it is up (address: ')}
            <span className="font-mono text-zinc-300">{apiBase}</span>
            {t('）。', ').')}
          </p>
          <p className="text-[11px] text-zinc-500 leading-relaxed flex gap-2">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-500" />
            {t(
              '守护进程和本页面的 RGB 灯效标签页都会控制键盘灯光。想用 RGB 标签页时，请先在这里关闭「灯光」。',
              'The daemon and this page’s RGB tabs both drive the keyboard lights. To use the RGB tab, turn off “Lighting” here first.',
            )}
          </p>
        </div>
      )}

      {config && (
        <div className={`space-y-6 ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
          {config.lighting && config.enabled && (
            <div className="text-[11px] text-cyan-200/80 bg-cyan-950/30 border border-cyan-900/50 rounded-xl px-4 py-2.5 flex gap-2">
              <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-cyan-400" />
              {t(
                '灯光开启时，键盘 LED 由守护进程控制；RGB 灯效标签页的修改会被覆盖。需要使用 RGB 标签页时请关闭下方「灯光总开关」。',
                'While lighting is on, the daemon controls the keyboard LEDs and will override changes from the RGB tab. Turn off “Lighting” below to use the RGB tab.',
              )}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="space-y-6">
              {/* Master */}
              <Card icon={Power} iconClass="text-red-400" title={t('总开关', 'Master')}>
                <Row
                  title={t('启用 Vibe Coding', 'Enable Vibe Coding')}
                  desc={t('关闭后守护进程不再响应 Agent 事件和旋钮', 'When off, the daemon ignores agent events and the knob')}
                >
                  <Switch checked={config.enabled} onChange={toggle('enabled')} />
                </Row>
              </Card>

              {/* Knob */}
              <Card icon={Gauge} iconClass="text-cyan-400" title={t('旋钮', 'Knob')}>
                <Row
                  dim={masterOff}
                  title={t('旋转调思考强度', 'Rotate to adjust effort')}
                  desc={t('旋钮转动时调节推理强度，而不是音量', 'Turning the knob changes reasoning effort instead of volume')}
                >
                  <Switch checked={config.knob_effort} onChange={toggle('knob_effort')} />
                </Row>
                <Row
                  dim={masterOff}
                  title={t('按下切换音量/强度', 'Press to switch volume/effort')}
                  desc={t('按下旋钮在音量模式和强度模式之间切换', 'Press the knob to switch between volume and effort mode')}
                >
                  <Switch checked={config.knob_press_toggle} onChange={toggle('knob_press_toggle')} />
                </Row>
                <Row
                  dim={masterOff}
                  title={t('来回快转唤起 Codex', 'Wiggle to bring up Codex')}
                  desc={t('强度模式下快速上下来回转旋钮，把 Codex 拉到前台（强度不变）', 'Quickly turn the knob back and forth in effort mode to bring Codex to the front (effort unchanged)')}
                >
                  <Switch checked={config.wiggle_focus ?? true} onChange={toggle('wiggle_focus')} />
                </Row>
                <div className={`space-y-2 pt-3 ${masterOff || config.wiggle_focus === false ? 'opacity-50' : ''}`}>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-zinc-400">{t('唤起灵敏度', 'Wiggle sensitivity')}</span>
                    <span className="font-mono text-cyan-400 font-semibold">{config.wiggle_sensitivity ?? 5}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={config.wiggle_sensitivity ?? 5}
                    onChange={(e) => saveDebounced({ wiggle_sensitivity: parseInt(e.target.value, 10) })}
                    className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-zinc-800 rounded-lg appearance-none"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>{t('迟钝：来回 5 次', 'Low: 5 reversals')}</span>
                    <span>{t('灵敏：来回 2 次', 'High: 2 reversals')}</span>
                  </div>
                </div>
              </Card>

              {/* Lighting */}
              <Card icon={Lightbulb} iconClass="text-amber-400" title={t('灯光', 'Lighting')}>
                <Row
                  dim={masterOff}
                  title={t('灯光总开关', 'Lighting')}
                  desc={t('关闭后守护进程不再控制键盘 LED', 'When off, the daemon leaves the keyboard LEDs alone')}
                >
                  <Switch checked={config.lighting} onChange={toggle('lighting')} />
                </Row>
                <Row
                  dim={masterOff || lightingOff}
                  title={t('数字行进度条 (1 至 =)', 'Number-row progress bar (1 to =)')}
                  desc={t('用功能键行显示任务完成进度', 'Function-key row shows task progress')}
                >
                  <Switch checked={config.progress_bar} onChange={toggle('progress_bar')} />
                </Row>
                <Row
                  dim={masterOff || lightingOff}
                  title={t('Esc 颜色显示强度', 'Esc color shows effort')}
                  desc={t('蓝→绿→黄→橙→红 = 低→最高；音量模式时为白色', 'Blue→green→yellow→orange→red = low→max; white in volume mode')}
                >
                  <Switch checked={config.effort_leds} onChange={toggle('effort_leds')} />
                </Row>
                <Row
                  dim={masterOff || lightingOff}
                  title={t('F1–F12 状态色', 'F1–F12 status color')}
                  desc={t('思考蓝、工具紫、等你确认橙、完成绿，空闲熄灭', 'Thinking blue, tool purple, waiting orange, done green, off when idle')}
                >
                  <Switch checked={config.status_colors} onChange={toggle('status_colors')} />
                </Row>
                <Row
                  dim={masterOff || lightingOff}
                  title={t('旋钮灯模式指示', 'Knob light mode indicator')}
                  desc={t('旋钮灯青色为强度模式，白色为音量模式', 'Knob light cyan = effort mode, white = volume mode')}
                >
                  <Switch checked={config.mode_indicator} onChange={toggle('mode_indicator')} />
                </Row>
              </Card>
            </div>

            <div className="space-y-6">
              {/* Agents */}
              <Card icon={Bot} iconClass="text-purple-400" title="Agent">
                <Row
                  dim={masterOff}
                  title={t('Codex 桌面端', 'Codex Desktop')}
                  desc={t('状态灯 + 旋钮调强度（快捷键已自动绑定）', 'Status lights + knob effort (shortcut bound automatically)')}
                >
                  {hookButton('codex')}
                  <Switch checked={config.agent_codex_desktop} onChange={toggle('agent_codex_desktop')} />
                </Row>
                <Row
                  dim={masterOff}
                  title="Codex CLI"
                  desc={t('终端里运行 codex 时，旋钮发送 Alt+. / Alt+,', 'In a terminal running codex, the knob sends Alt+. / Alt+,')}
                >
                  <Switch checked={!!config.agent_codex_cli} onChange={toggle('agent_codex_cli' as any)} />
                </Row>

                <div className={`pt-3 border-t border-[#1c1c1c] space-y-2.5 ${masterOff ? 'opacity-50' : ''}`}>
                  <div className="flex items-center gap-2">
                    <Keyboard className="w-3.5 h-3.5 text-zinc-400" />
                    <span className="text-xs font-semibold text-zinc-200">{t('Codex 桌面端快捷键', 'Codex Desktop shortcuts')}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {(['up', 'down'] as const).map((which) => (
                      <label key={which} className="space-y-1 block">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                          {which === 'up' ? t('提高强度', 'Raise effort') : t('降低强度', 'Lower effort')}
                        </span>
                        <input
                          value={shortcutDraft[which]}
                          onChange={(e) => setShortcutDraft((d) => ({ ...d, [which]: e.target.value }))}
                          onBlur={() => commitShortcut(which)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                          placeholder={which === 'up' ? 'ctrl+alt+up' : 'ctrl+alt+down'}
                          spellCheck={false}
                          className="w-full bg-[#141414] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-cyan-600"
                        />
                      </label>
                    ))}
                  </div>
                  <p className="text-[10px] text-zinc-500 leading-snug">
                    {t(
                      '桌面端快捷键会自动写入 Codex 的快捷键配置；首次使用需重启一次 Codex',
                      'Desktop shortcuts are written into Codex keybindings automatically; restart Codex once the first time',
                    )}
                  </p>
                </div>
              </Card>

              {/* Appearance */}
              <Card icon={Palette} iconClass="text-pink-400" title={t('外观', 'Appearance')}>
                <div className={`space-y-2 pb-4 ${masterOff || lightingOff ? 'opacity-50' : ''}`}>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-zinc-400">{t('亮度', 'Brightness')}</span>
                    <span className="font-mono text-cyan-400 font-semibold">{config.brightness}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={config.brightness}
                    onChange={(e) => saveDebounced({ brightness: parseInt(e.target.value, 10) })}
                    className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-zinc-800 rounded-lg appearance-none"
                  />
                </div>

                <Row
                  title={t('完成状态保持时间', 'Done state timeout')}
                  desc={t('任务完成后显示「完成」灯效的秒数', 'Seconds the “done” lighting stays before returning to idle')}
                >
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={config.done_timeout}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10);
                      if (!Number.isNaN(n) && n >= 0) saveDebounced({ done_timeout: n });
                    }}
                    className="w-20 bg-[#141414] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-zinc-200 text-right focus:outline-none focus:border-cyan-600"
                  />
                  <span className="text-[10px] font-mono text-zinc-500">{t('秒', 's')}</span>
                </Row>

                <div className="pt-3 border-t border-[#1c1c1c] space-y-2">
                  <span className="text-xs font-semibold text-zinc-200 block">{t('状态颜色', 'Status colors')}</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {COLOR_KEYS.map((k) => (
                      <label
                        key={k}
                        className="flex items-center gap-2 bg-[#141414] border border-[#2a2a2a] hover:border-[#3a3a3a] rounded-lg px-2 py-1.5 cursor-pointer transition-all"
                      >
                        <input
                          type="color"
                          value={colors[k]}
                          onChange={(e) => saveDebounced({ colors: { ...colors, [k]: e.target.value } })}
                          className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[10px] text-zinc-300 truncate">{statusLabel(k)}</div>
                          <div className="text-[9px] font-mono text-zinc-500 uppercase">{colors[k]}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              </Card>

              {/* Preview */}
              <Card icon={Play} iconClass="text-emerald-400" title={t('灯效预览', 'Preview')}>
                <div className="flex flex-wrap gap-2">
                  {PREVIEW_STATUSES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => preview(s)}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-2 bg-[#181818] text-zinc-300 border border-[#2a2a2a] hover:text-white hover:bg-[#222222] transition-all"
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: colors[s] }} />
                      {statusLabel(s)}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-zinc-500 mt-3">
                  {t('在键盘上临时显示该状态的灯效。', 'Temporarily shows that status on the keyboard lights.')}
                </p>
              </Card>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
