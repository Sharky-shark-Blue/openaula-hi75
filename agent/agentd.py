"""Hi75 Vibe Coding 助手守护进程 v2 (Windows)

- 旋钮旋转 -> 调思考强度: Claude Code 发 Shift+Up/Down; Codex 桌面端发自定义快捷键
- 旋钮按下 -> 强度模式 / 音量模式 切换
- 灯光: F1-F12 进度条, 数字 1-5 强度, 其余键底色 = Agent 状态
- HTTP 127.0.0.1:7575: hooks 事件 (/event) + 网页设置 API (/api/*)
"""
import ctypes, ctypes.wintypes as wt, json, math, os, signal, sys, threading, time, shutil, subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FROZEN = getattr(sys, "frozen", False)
HERE = os.path.dirname(sys.executable) if FROZEN else os.path.dirname(os.path.abspath(__file__))
BUNDLE = getattr(sys, "_MEIPASS", HERE)
sys.path.insert(0, HERE)
from hi75 import Hi75, LED, FROW, NUMROW
PROGROW = ["1","2","3","4","5","6","7","8","9","0","-","="]  # 进度: 数字行 12 键
EFFROW = FROW[:5]  # 强度: F1–F5

PORT = 7575
WEB_DIR = os.path.join(BUNDLE, "web")
from collections import deque
DEBUG = deque(maxlen=200)
def dbg(msg):
    DEBUG.append(time.strftime("%H:%M:%S ") + msg)
STATE_FILE = os.path.join(HERE, "state.json")
CONFIG_FILE = os.path.join(HERE, "config.json")
LEVELS = ["low", "medium", "high", "xhigh", "max"]
LEVEL_COLORS = [(0, 200, 255), (0, 255, 120), (255, 220, 0), (255, 110, 0), (255, 0, 40)]

DEFAULT_CONFIG = {
    "enabled": True,
    "knob_effort": True, "knob_press_toggle": True,
    "wiggle_focus": True, "wiggle_sensitivity": 5, "codex_path": "",
    "lighting": True, "progress_bar": True, "effort_leds": True, "status_colors": True, "mode_indicator": True,
    "agent_claude": False, "agent_codex_desktop": True, "agent_codex_cli": True,
    "cli_shortcut_up": "alt+.", "cli_shortcut_down": "alt+,",
    "cli_apps": "windowsterminal.exe,openconsole.exe,conhost.exe,cmd.exe,powershell.exe,pwsh.exe,wezterm-gui.exe,alacritty.exe,mintty.exe,tabby.exe,warp.exe,code.exe,cursor.exe,windsurf.exe,shuncode.exe",
    "codex_shortcut_up": "ctrl+alt+up", "codex_shortcut_down": "ctrl+alt+down",
    "codex_effort_via_config": True, "autostart": True, "codex_top_level": "ultra",
    "brightness": 100, "done_timeout": 15,
    "colors": {"idle": "#000000", "thinking": "#003cff", "tool": "#9600ff", "waiting": "#ff8c00",
               "done": "#00ff3c", "error": "#ff0000", "progress": "#00ff50"},
}

# ---------------------------------------------------------------- state / config
STOP = threading.Event()
lock = threading.Lock()
S = {"status": "idle", "since": time.time(), "done": 0, "total": 0, "tools": 0,
     "level": 1, "mode": "effort", "flash": 0.0, "agent": "", "hid_connected": False,
     "test_until": 0.0}
CFG = json.loads(json.dumps(DEFAULT_CONFIG))

def merge(dst, src):
    for k, v in src.items():
        if k not in DEFAULT_CONFIG and dst is CFG: continue
        if isinstance(v, dict) and isinstance(dst.get(k), dict): merge(dst[k], v)
        else: dst[k] = v

def load():
    try: merge(CFG, json.load(open(CONFIG_FILE, encoding="utf-8")))
    except Exception: pass
    try:
        d = json.load(open(STATE_FILE, encoding="utf-8"))
        S["level"] = max(0, min(4, int(d.get("level", 1))))
        S["mode"] = d.get("mode") if d.get("mode") in ("effort", "volume") else "effort"
    except Exception: pass

def save_config():
    json.dump(CFG, open(CONFIG_FILE, "w", encoding="utf-8"), indent=2, ensure_ascii=False)

def save_state():
    try: json.dump({"level": S["level"], "mode": S["mode"]}, open(STATE_FILE, "w", encoding="utf-8"))
    except Exception: pass

def set_status(st):
    S["test_active"] = False
    S["status"] = st; S["since"] = time.time()

# ---------------------------------------------------------------- hook events
# 多会话: 每个 session 各自记状态, 键盘显示最紧急的那个 (参考 openpad / claude-color)
SESSIONS = {}
URGENCY = {"error": 5, "waiting": 4, "tool": 3, "thinking": 2, "done": 1, "idle": 0}
WAITING_MAX = 600      # 等待确认超过 10 分钟视为已离开 -> idle (claude-color)
STALE_MAX = 1800       # 30 分钟无任何事件的会话视为已死, 移除

def _sess(sid, agent):
    s = SESSIONS.get(sid)
    if s is None:
        s = SESSIONS[sid] = {"status": "idle", "since": time.time(), "last": time.time(),
                             "done": 0, "total": 0, "tools": 0, "agent": agent}
    s["last"] = time.time(); s["agent"] = agent
    return s

def _set(s, st):
    s["status"] = st; s["since"] = time.time()

def on_event(ev):
    name = ev.get("hook_event_name") or ev.get("_event") or ""
    agent = ev.get("_agent") or "claude"
    if agent == "claude" and not CFG["agent_claude"]: return
    if agent == "codex" and not (CFG["agent_codex_desktop"] or CFG.get("agent_codex_cli")): return
    sid = str(ev.get("session_id") or ev.get("thread_id") or ev.get("conversation_id") or f"{agent}-default")
    tool = ev.get("tool_name") or ""
    ti = ev.get("tool_input") or {}
    if isinstance(ti, str):
        try: ti = json.loads(ti)
        except Exception: ti = {}
    with lock:
        S["test_active"] = False
        if name == "SessionEnd":
            SESSIONS.pop(sid, None); S["agent"] = agent; return
        s = _sess(sid, agent); S["agent"] = agent
        if name == "UserPromptSubmit":
            _set(s, "thinking"); s["done"] = s["total"] = s["tools"] = 0
        elif name == "PreToolUse":
            _set(s, "tool"); s["tools"] += 1
            items = ti.get("todos") if tool == "TodoWrite" else ti.get("plan") if tool == "update_plan" else None
            if isinstance(items, list) and items:
                s["total"] = len(items)
                s["done"] = sum(1 for t in items if isinstance(t, dict) and t.get("status") == "completed")
        elif name in ("PostToolUse", "PostToolUseFailure", "PreModelRequest", "SubagentStop"):
            if s["status"] != "idle": _set(s, "thinking")
        elif name == "PermissionRequest":
            _set(s, "waiting")
        elif name == "Notification":
            nt = ev.get("notification_type") or ""
            if nt in ("idle_prompt", "agent_completed"): _set(s, "done")
            elif nt in ("", "permission_prompt", "elicitation_dialog", "agent_needs_input"): _set(s, "waiting")
        elif name == "Stop":
            if s["total"]: s["done"] = s["total"]
            _set(s, "done")
        elif name == "StopFailure":
            _set(s, "error")
        elif name in ("SessionStart", "Interrupt"):
            _set(s, "idle")

def winner(t):
    """衰减各会话状态, 返回最紧急的会话 (无则 None)."""
    for sid in list(SESSIONS):
        s = SESSIONS[sid]
        if t - s["last"] > STALE_MAX and s["status"] != "idle": _set(s, "idle")
        if t - s["last"] > STALE_MAX * 4: SESSIONS.pop(sid); continue
        if s["status"] == "done" and t - s["since"] > CFG["done_timeout"]: _set(s, "idle")
        if s["status"] == "waiting" and t - s["since"] > WAITING_MAX: _set(s, "idle")
    live = [s for s in SESSIONS.values() if s["status"] != "idle"]
    if not live: return None
    return max(live, key=lambda s: (URGENCY.get(s["status"], 0), s["since"]))

# ---------------------------------------------------------------- hooks install
HOOK_PY = os.path.join(HERE, "hook.py").replace("\\", "/")
def is_ours(cmd):
    return "hi75-agent/hook.py" in cmd or ("Hi75Agent" in cmd and "--hook " in cmd) or "127.0.0.1:7575/event" in cmd
CLAUDE_SETTINGS = os.path.expanduser("~/.claude/settings.json")
CODEX_HOOKS = os.path.join(os.environ.get("ProgramData", r"C:\ProgramData"), "OpenAI", "Codex", "hooks.json")
CODEX_USER_HOOKS = os.path.expanduser("~/.codex/hooks.json")
CLAUDE_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd"]
CODEX_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest", "Stop", "Interrupt", "SessionEnd"]

def _ours(groups):
    return any(is_ours(h.get("command", "")) for g in groups for h in g.get("hooks", []))

def hooks_status():
    out = {}
    for agent, path in (("claude", CLAUDE_SETTINGS), ("codex", CODEX_HOOKS)):
        try:
            hooks = json.load(open(path, encoding="utf-8")).get("hooks", {})
            out[agent] = any(_ours(v) for v in hooks.values() if isinstance(v, list))
        except Exception:
            out[agent] = False
    return out

def ensure_codex_system_layer():
    # 系统层只有在 %ProgramData%\OpenAI\Codex\config.toml 存在时才加载, 旁边的 hooks.json 才会生效(且免信任)
    p = os.path.join(os.path.dirname(CODEX_HOOKS), "config.toml")
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, "w", encoding="utf-8").write("# Hi75 Vibe Coding: enables system-level hooks.json\n")

def hooks_set(agent, install):
    if agent == "codex" and install: ensure_codex_system_layer()
    path, events = (CLAUDE_SETTINGS, CLAUDE_EVENTS) if agent == "claude" else (CODEX_HOOKS, CODEX_EVENTS)
    cfg = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
    before_txt = json.dumps(cfg, sort_keys=True)
    hooks = cfg.setdefault("hooks", {})
    for ev in events:
        groups = hooks.setdefault(ev, [])
        groups[:] = [g for g in groups if not any(is_ours(h.get("command", "")) for h in g.get("hooks", []))]
        if install:
            # 用系统自带 curl 直接推送, 启动快 (onefile exe 冷启动会超时); 回包 {} 满足 Codex Stop 的 JSON 要求
            # Codex 用会话 shell(Windows 默认 PowerShell)跑 hook: 用 curl.exe(避开 PS 的 curl 别名), $input 转发 hook JSON
            url = f"http://127.0.0.1:{PORT}/event?agent={agent}&event={ev}"
            if agent == "codex":
                cmd = f"$input | curl.exe -s -m 2 -X POST -H 'Content-Type: application/json' --data-binary '@-' '{url}'"
            else:
                cmd = f'curl -s -m 2 -X POST -H "Content-Type: application/json" --data-binary @- "{url}"'
            h = {"type": "command", "command": cmd, "timeout": 3 if ev in ("SessionEnd", "Interrupt") else 5}
            entry = {"hooks": [h]}
            if ev in ("PreToolUse", "PostToolUse", "PermissionRequest"): entry["matcher"] = "*"
            groups.append(entry)
        if not groups: del hooks[ev]
    if json.dumps(cfg, sort_keys=True) != before_txt:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        bak = path + ".bak-hi75"
        if os.path.exists(path) and not os.path.exists(bak): shutil.copy(path, bak)
        json.dump(cfg, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    if agent == "codex":  # 清掉旧的用户级 hooks, 避免重复且需要信任
        try:
            if os.path.exists(CODEX_USER_HOOKS):
                u = json.load(open(CODEX_USER_HOOKS, encoding="utf-8"))
                for ev, groups in list(u.get("hooks", {}).items()):
                    groups[:] = [g for g in groups if not any(is_ours(x.get("command", "")) for x in g.get("hooks", []))]
                    if not groups: del u["hooks"][ev]
                if u.get("hooks"): json.dump(u, open(CODEX_USER_HOOKS, "w", encoding="utf-8"), indent=2)
                else: os.remove(CODEX_USER_HOOKS)
        except Exception as e:
            dbg(f"clean user hooks error {e}")
    return "已安装" if install else "已移除"

# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) or b"{}"
        try: return json.loads(raw)
        except Exception: return {}

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def state(self):
        with lock:
            effective_status(time.time()); st = dict(S)
            st["sessions"] = sum(1 for x in SESSIONS.values() if x["status"] != "idle")
        return {"sessions": st["sessions"], "online": True, "status": st["status"], "done": st["done"], "total": st["total"],
                "level": st["level"], "level_name": LEVELS[st["level"]], "mode": st["mode"],
                "agent": st["agent"], "hid_connected": st["hid_connected"], "frames": st.get("frames", 0), "hooks": hooks_status()}

    def do_GET(self):
        p = self.path.split("?")[0]
        if p == "/quit":
            self._json({"ok": True}); STOP.set(); return
        if p == "/api/config": return self._json(CFG)
        if p == "/api/state": return self._json(self.state())
        if p == "/api/debug": return self._json(list(DEBUG))
        return self.static(p)

    def static(self, p):
        rel = "index.html" if p in ("", "/") else p.lstrip("/")
        full = os.path.normpath(os.path.join(WEB_DIR, rel))
        if not full.startswith(os.path.normpath(WEB_DIR)) or not os.path.isfile(full):
            full = os.path.join(WEB_DIR, "index.html")
            if not os.path.isfile(full): return self._json({"error": "web ui not built"}, 404)
        ext = os.path.splitext(full)[1].lower()
        ctype = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
                 ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json",
                 ".woff2": "font/woff2", ".webp": "image/webp"}.get(ext, "application/octet-stream")
        data = open(full, "rb").read()
        self.send_response(200); self._cors(); self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

    def do_POST(self):
        p = self.path.split("?")[0]
        try:
            data = self._body()
            if p == "/event":
                from urllib.parse import urlparse, parse_qs
                q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                if not isinstance(data, dict): data = {}
                if q.get("agent"): data["_agent"] = q["agent"]
                if q.get("event"): data.setdefault("hook_event_name", q["event"])
                dbg(f"event {data.get('_agent')} {data.get('hook_event_name')}")
                on_event(data); return self._json({})  # Codex Stop 要求 stdout 为 JSON
            if p == "/api/config":
                before = {a: agent_wanted(a) for a in ("claude", "codex")}
                with lock:
                    merge(CFG, data)
                    for a in ("claude", "codex"):
                        if agent_wanted(a) != before[a]:
                            try: hooks_set(a, agent_wanted(a))
                            except Exception as e: dbg(f"hooks {a} {e}")
                    if "autostart" in data and FROZEN:
                        try: set_autostart(bool(data["autostart"]))
                        except Exception as e: dbg(f"autostart {e}")
                    if any(k in data for k in ("codex_shortcut_up", "codex_shortcut_down", "agent_codex_desktop")):
                        threading.Thread(target=ensure_codex_keybindings, daemon=True).start()
                    CFG["brightness"] = max(0, min(100, int(CFG["brightness"])))
                    CFG["done_timeout"] = max(1, int(CFG["done_timeout"]))
                    save_config()
                return self._json(CFG)
            if p == "/api/hooks":
                agent = data.get("agent")
                if agent not in ("claude", "codex"): return self._json({"ok": False, "message": "agent 无效"}, 400)
                return self._json({"ok": True, "message": hooks_set(agent, bool(data.get("install", True)))})
            if p == "/api/level":
                with lock:
                    S["level"] = max(0, min(4, int(data.get("level", 1)))); S["flash"] = time.time(); save_state()
                schedule_codex_effort()
                return self._json(self.state())
            if p == "/api/test":
                with lock:
                    set_status(data.get("status", "thinking"))
                    S["done"] = int(data.get("done", 0)); S["total"] = int(data.get("total", 0))
                    S["test_until"] = time.time() + float(data.get("seconds", 5)); S["test_active"] = True
                return self._json(self.state())
            self._json({"error": "not found"}, 404)
        except Exception as e:
            self._json({"ok": False, "message": str(e)}, 400)

    def log_message(self, *a): pass

# ---------------------------------------------------------------- foreground app
psapi = ctypes.WinDLL("kernel32", use_last_error=True)
user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = psapi

def foreground_exe():
    try:
        hwnd = user32.GetForegroundWindow()
        pid = wt.DWORD(); user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        h = kernel32.OpenProcess(0x1000, False, pid.value)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h: return ""
        buf = ctypes.create_unicode_buffer(1024); n = wt.DWORD(1024)
        kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)); kernel32.CloseHandle(h)
        return buf.value
    except Exception:
        return ""

def is_codex_desktop(exe):
    e = exe.replace("/", "\\").lower()
    if "\\openai.codex_" in e: return True
    if e.endswith("\\chatgpt.exe"): return True  # Codex 桌面端主进程 (含便携版)
    return e.endswith("\\codex.exe") and os.path.exists(os.path.join(os.path.dirname(exe), "resources"))

# ---------------------------------------------------------------- volume guard
class VolumeGuard:
    """旋钮音量由 Windows 直接处理, 键盘钩子拦不住; 思考强度模式下把系统音量/静音立刻恢复原值."""
    def __init__(self):
        self.ev = threading.Event(); self.last_knob = 0; self.saved = None
    def knob_event(self):
        self.last_knob = time.time(); self.ev.set()
    def run(self):
        try:
            import comtypes; comtypes.CoInitialize()
            from pycaw.pycaw import AudioUtilities
            vol = AudioUtilities.GetSpeakers().EndpointVolume
        except Exception as e:
            dbg(f"volume guard unavailable: {e}"); return
        dbg("volume guard ready")
        while not STOP.is_set():
            hit = self.ev.wait(0.3)
            try:
                if hit:
                    self.ev.clear()
                    if self.saved is None: continue
                    lvl, mute = self.saved
                    for delay in (0.0, 0.04, 0.12, 0.3):
                        time.sleep(delay)
                        if abs(vol.GetMasterVolumeLevelScalar() - lvl) > 0.001: vol.SetMasterVolumeLevelScalar(lvl, None)
                        if vol.GetMute() != mute: vol.SetMute(mute, None)
                elif time.time() - self.last_knob > 1.0:
                    self.saved = (vol.GetMasterVolumeLevelScalar(), vol.GetMute())
            except Exception as e:
                dbg(f"volume guard error {e}"); time.sleep(1)
VOLGUARD = VolumeGuard()

# ---------------------------------------------------------------- codex effort
import re
CODEX_CONFIG = os.path.expanduser("~/.codex/config.toml")
_codex_timer = None
def codex_level_name(level):
    names = ["low", "medium", "high", "xhigh", CFG.get("codex_top_level") or "max"]
    return names[level]

def write_codex_effort():
    try:
        name = codex_level_name(S["level"])
        txt = open(CODEX_CONFIG, encoding="utf-8").read() if os.path.exists(CODEX_CONFIG) else ""
        head, sep, rest = txt.partition("\n[")
        line = f'model_reasoning_effort = "{name}"'
        if re.search(r'(?m)^model_reasoning_effort\s*=.*$', head):
            head = re.sub(r'(?m)^model_reasoning_effort\s*=.*$', line, head)
        else:
            head = line + "\n" + head
        open(CODEX_CONFIG, "w", encoding="utf-8").write(head + sep + rest)
        dbg(f"codex config effort -> {name}")
    except Exception as e:
        dbg(f"codex config error {e}")

def schedule_codex_effort():
    global _codex_timer
    if not ((CFG["agent_codex_desktop"] or CFG.get("agent_codex_cli")) and CFG["codex_effort_via_config"]): return
    if _codex_timer: _codex_timer.cancel()
    _codex_timer = threading.Timer(0.4, write_codex_effort); _codex_timer.daemon = True; _codex_timer.start()

# ---------------------------------------------------------------- knob hook
WH_KEYBOARD_LL, WM_KEYDOWN, WM_SYSKEYDOWN = 13, 0x0100, 0x0104
VK_VOLUME_MUTE, VK_VOLUME_DOWN, VK_VOLUME_UP = 0xAD, 0xAE, 0xAF
VK = {"shift": 0x10, "ctrl": 0x11, "alt": 0x12, "win": 0x5B, "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
      "pageup": 0x21, "pagedown": 0x22, "=": 0xBB, "-": 0xBD, "[": 0xDB, "]": 0xDD,
      ".": 0xBE, ",": 0xBC, "period": 0xBE, "comma": 0xBC,
      **{f"f{i}": 0x6F + i for i in range(1, 25)}}
EXTENDED = {0x25, 0x26, 0x27, 0x28, 0x21, 0x22}
MARK = 0x48493735

class KBDLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [("vkCode", wt.DWORD), ("scanCode", wt.DWORD), ("flags", wt.DWORD),
                ("time", wt.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

HOOKPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wt.WPARAM, wt.LPARAM)
user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wt.HINSTANCE, wt.DWORD]
user32.SetWindowsHookExW.restype = wt.HHOOK
user32.CallNextHookEx.argtypes = [wt.HHOOK, ctypes.c_int, wt.WPARAM, wt.LPARAM]
user32.CallNextHookEx.restype = ctypes.c_ssize_t
user32.keybd_event.argtypes = [wt.BYTE, wt.BYTE, wt.DWORD, ctypes.c_size_t]

def parse_combo(s):
    vks = []
    for part in (s or "").lower().replace(" ", "").split("+"):
        if part in VK: vks.append(VK[part])
        elif len(part) == 1 and part.isalnum(): vks.append(ord(part.upper()))
    return vks

def send_combo(vks):
    if not vks: return
    for vk in vks: user32.keybd_event(vk, 0, 0x1 if vk in EXTENDED else 0, MARK); time.sleep(0.005)
    for vk in reversed(vks): user32.keybd_event(vk, 0, (0x1 if vk in EXTENDED else 0) | 0x2, MARK)

# ---------------------------------------------------------------- wiggle -> focus Codex
_wig = deque(maxlen=16)
WIG_R = [5, 5, 4, 4, 3, 3, 3, 2, 2, 2]

def wiggle_params():
    s = max(1, min(10, int(CFG.get("wiggle_sensitivity", 5) or 5)))
    return WIG_R[s - 1], 0.6 + 0.06 * s

def wiggle_check(step, level_before):
    """记录一次转动；检测到快速来回转动返回手势开始前的强度，否则 None"""
    if not CFG.get("wiggle_focus", True): return None
    now = time.time(); need, win = wiggle_params()
    _wig.append((now, step, level_before))
    while _wig and now - _wig[0][0] > win: _wig.popleft()
    ev = list(_wig); rev = sum(1 for a, b in zip(ev, ev[1:]) if a[1] != b[1])
    if rev >= need:
        start = ev[0][2]; _wig.clear(); return start
    return None

WNDENUMPROC = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
for _f in ("IsWindowVisible", "GetWindowTextLengthW", "IsIconic", "BringWindowToTop", "SetForegroundWindow"):
    getattr(user32, _f).argtypes = [wt.HWND]
user32.GetWindow.argtypes = [wt.HWND, wt.UINT]; user32.GetWindow.restype = wt.HWND
user32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
user32.SetActiveWindow.argtypes = [wt.HWND]; user32.SetActiveWindow.restype = wt.HWND
user32.GetForegroundWindow.restype = wt.HWND
user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
user32.EnumWindows.argtypes = [WNDENUMPROC, wt.LPARAM]
user32.AttachThreadInput.argtypes = [wt.DWORD, wt.DWORD, wt.BOOL]
kernel32.OpenProcess.restype = wt.HANDLE
kernel32.QueryFullProcessImageNameW.argtypes = [wt.HANDLE, wt.DWORD, wt.LPWSTR, ctypes.POINTER(wt.DWORD)]
kernel32.CloseHandle.argtypes = [wt.HANDLE]

def hwnd_exe(hwnd):
    pid = wt.DWORD(); user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    h = kernel32.OpenProcess(0x1000, False, pid.value)
    if not h: return ""
    buf = ctypes.create_unicode_buffer(1024); n = wt.DWORD(1024)
    kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(n)); kernel32.CloseHandle(h)
    return buf.value

def find_codex_window():
    found = []
    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd) or user32.GetWindow(hwnd, 4): return True  # GW_OWNER
        if user32.GetWindowTextLengthW(hwnd) == 0: return True
        exe = hwnd_exe(hwnd)
        if exe and is_codex_desktop(exe): found.append((hwnd, exe)); return False
        return True
    user32.EnumWindows(WNDENUMPROC(cb), 0)
    return found[0] if found else (None, "")

def focus_codex():
    try:
        hwnd, exe = find_codex_window()
        if not hwnd:
            path = CFG.get("codex_path") or ""
            if path and os.path.exists(path):
                dbg(f"wiggle: launch {path}"); subprocess.Popen([path], cwd=os.path.dirname(path))
            else: dbg("wiggle: codex window not found")
            return
        if exe and CFG.get("codex_path") != exe:
            CFG["codex_path"] = exe; save_config()
        if user32.IsIconic(hwnd): user32.ShowWindow(hwnd, 9)  # SW_RESTORE
        fg = user32.GetForegroundWindow()
        cur = kernel32.GetCurrentThreadId()
        fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
        attached = bool(fg_tid and fg_tid != cur and user32.AttachThreadInput(cur, fg_tid, True))
        user32.keybd_event(0x12, 0, 0, MARK); user32.keybd_event(0x12, 0, 0x2, MARK)  # 解除前台锁
        user32.BringWindowToTop(hwnd); user32.SetForegroundWindow(hwnd); user32.SetActiveWindow(hwnd)
        if attached: user32.AttachThreadInput(cur, fg_tid, False)
        dbg(f"wiggle: focus codex ok={user32.GetForegroundWindow() == hwnd}")
    except Exception as e:
        dbg(f"wiggle: focus error {e}")

def knob(vk):
    """返回 True 表示吞掉该按键"""
    if not CFG["enabled"]: return False
    with lock:
        if vk == VK_VOLUME_MUTE:
            if not CFG["knob_press_toggle"]: return False
            S["mode"] = "volume" if S["mode"] == "effort" else "effort"
            S["flash"] = time.time(); save_state(); dbg(f"knob press -> mode {S['mode']}"); return True
        if not CFG["knob_effort"] or S["mode"] != "effort": return False
        step = 1 if vk == VK_VOLUME_UP else -1
        before = S["level"]
        start = wiggle_check(step, before)
        if start is not None:
            S["level"] = start; S["flash"] = time.time(); save_state()
    if start is not None:
        dbg(f"wiggle -> focus codex, level back to {LEVELS[start]}")
        schedule_codex_effort()
        threading.Thread(target=focus_codex, daemon=True).start()
        return True
    with lock:
        new = max(0, min(4, S["level"] + step)); changed = new != S["level"]
        S["level"] = new; S["flash"] = time.time(); save_state()
    dbg(f"knob {'up' if step > 0 else 'down'} -> {LEVELS[S['level']]}")
    if changed:
        exe = foreground_exe()
        dbg(f"foreground {os.path.basename(exe)}")
        schedule_codex_effort()
        name = os.path.basename(exe).lower()
        cli_apps = [a.strip().lower() for a in CFG.get("cli_apps", "").split(",") if a.strip()]
        combo = None
        if is_codex_desktop(exe):
            if CFG["agent_codex_desktop"]:
                combo = parse_combo(CFG["codex_shortcut_up" if step > 0 else "codex_shortcut_down"])
        elif CFG.get("agent_codex_cli") and name in cli_apps:
            combo = parse_combo(CFG["cli_shortcut_up" if step > 0 else "cli_shortcut_down"])
        if combo:
            dbg(f"send {'+'.join(hex(v) for v in combo)} -> {name}")
            threading.Thread(target=send_combo, args=(combo,), daemon=True).start()
    return True

_swallow_up = set()
_hook_ref = None
def hook_thread():
    global _hook_ref
    def proc(nCode, wParam, lParam):
        if nCode == 0:
            k = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
            if k.dwExtraInfo != MARK and k.vkCode in (VK_VOLUME_UP, VK_VOLUME_DOWN, VK_VOLUME_MUTE):
                if wParam in (WM_KEYDOWN, WM_SYSKEYDOWN):
                    dbg(f"vk {hex(k.vkCode)} injected={bool(k.flags & 0x10)}")
                    if knob(k.vkCode):
                        _swallow_up.add(k.vkCode)
                        VOLGUARD.knob_event()
                        return 1
                elif k.vkCode in _swallow_up:
                    _swallow_up.discard(k.vkCode); return 1
        return user32.CallNextHookEx(None, nCode, wParam, lParam)
    _hook_ref = HOOKPROC(proc)
    if not user32.SetWindowsHookExW(WH_KEYBOARD_LL, _hook_ref, None, 0):
        print("键盘钩子安装失败", ctypes.get_last_error()); return
    msg = wt.MSG()
    while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
        user32.TranslateMessage(ctypes.byref(msg)); user32.DispatchMessageW(ctypes.byref(msg))

# ---------------------------------------------------------------- lighting
def hexrgb(h):
    h = (h or "#000000").lstrip("#")
    try: return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    except Exception: return (0, 0, 0)

def scale(c, k):
    return tuple(max(0, min(255, int(v * k))) for v in c)

def effective_status(t):
    if S.get("test_active"):
        if t <= S["test_until"]: return S["status"], S["since"]
        S["test_active"] = False
    w = winner(t)
    if w is None:
        S["status"], S["done"], S["total"] = "idle", 0, 0
        return "idle", S["since"]
    S["status"], S["since"], S["done"], S["total"], S["tools"] = w["status"], w["since"], w["done"], w["total"], w["tools"]
    return w["status"], w["since"]

def render(t):
    """静态画面(本固件每次换色要写配置, 不做动画): Esc=思考强度, F1–F12=状态, 数字行=进度."""
    with lock:
        st, since = effective_status(t)
        done, total = S["done"], S["total"]
        level, mode = S["level"], S["mode"]
    colors = CFG["colors"]; gb = CFG["brightness"] / 100
    f = {i: (0, 0, 0) for i in LED.values()}
    if CFG["status_colors"] and st != "idle":
        c = hexrgb(colors.get(st))
        for key in FROW: f[LED[key]] = c
    if CFG["progress_bar"] and total:
        lit = round(12 * done / total); prog = hexrgb(colors.get("progress"))
        for n, key in enumerate(PROGROW): f[LED[key]] = prog if n < lit else (10, 10, 10)
    if CFG["effort_leds"]:
        f[LED["Esc"]] = LEVEL_COLORS[level] if mode == "effort" else (255, 255, 255)
    if CFG["mode_indicator"]:
        f[LED["Wheel"]] = (0, 220, 255) if mode == "effort" else (255, 255, 255)
    return {i: scale(c, gb) for i, c in f.items()}

def light_loop():
    kb = None; orig = None
    while not STOP.is_set():
        want = CFG["enabled"] and CFG["lighting"]
        try:
            if not want:
                if kb:
                    kb.write_config(orig); kb.close(); kb = None; S["hid_connected"] = False
                    print("灯光已关闭, 恢复原灯效")
                time.sleep(0.3); continue
            if kb is None:
                kb = Hi75(); orig = kb.enter_custom(); S["hid_connected"] = True
                print("Hi75 已连接, 进入自定义灯光模式"); dbg(f"lights connected, orig cfg {orig[:16].hex()}")
            if kb.frame(render(time.time())): S["frames"] = S.get("frames", 0) + 1
            time.sleep(0.08)
        except Exception as e:
            print("灯光错误, 2 秒后重连:", e); dbg(f"lights error {e}")
            try:
                if kb: kb.close()
            except Exception: pass
            kb = None; S["hid_connected"] = False; time.sleep(2)
    if kb:
        try: kb.write_config(orig); print("已恢复原灯效")
        except Exception: pass
        kb.close()

# ---------------------------------------------------------------- main
CODEX_KEYBINDINGS = os.path.expanduser("~/.codex/keybindings.json")
def to_accel(combo):
    names = {"ctrl": "CmdOrCtrl", "alt": "Alt", "shift": "Shift", "win": "Super", "up": "Up", "down": "Down",
             "left": "Left", "right": "Right", "pageup": "PageUp", "pagedown": "PageDown", "=": "=", "-": "-"}
    return "+".join(names.get(p, p.upper()) for p in combo.lower().replace(" ", "").split("+") if p)

def ensure_codex_keybindings():
    if not CFG["agent_codex_desktop"]: return
    try:
        cur = json.load(open(CODEX_KEYBINDINGS, encoding="utf-8")) if os.path.exists(CODEX_KEYBINDINGS) else []
        if not isinstance(cur, list): cur = []
        want = {"composer.increaseReasoningEffort": to_accel(CFG["codex_shortcut_up"]),
                "composer.decreaseReasoningEffort": to_accel(CFG["codex_shortcut_down"])}
        cur = [e for e in cur if not (isinstance(e, dict) and e.get("command") in want)]
        cur += [{"command": c, "key": k, "version": 1} for c, k in want.items()]
        json.dump(cur, open(CODEX_KEYBINDINGS, "w", encoding="utf-8"), indent=2)
        dbg(f"codex keybindings -> {want}")
    except Exception as e:
        dbg(f"codex keybindings error {e}")

def agent_wanted(agent):
    return CFG["agent_claude"] if agent == "claude" else (CFG["agent_codex_desktop"] or CFG.get("agent_codex_cli", False))

def ensure_hooks():
    st = hooks_status()
    for agent in ("claude", "codex"):
        try:
            if agent_wanted(agent): hooks_set(agent, True)  # 安装/刷新命令格式
            elif st.get(agent): hooks_set(agent, False)
        except Exception as e:
            print("hooks 安装失败", agent, e)

def run_hook(agent, event):
    import urllib.request
    try:
        raw = sys.stdin.buffer.read() if sys.stdin else b"{}"
        try: ev = json.loads(raw or b"{}")
        except Exception: ev = {}
        if not isinstance(ev, dict): ev = {}
        ev["_agent"] = agent; ev.setdefault("hook_event_name", event)
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}/event", data=json.dumps(ev).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        urllib.request.urlopen(req, timeout=0.5).read()
    except Exception:
        pass
    if agent == "codex" and event in ("Stop", "SubagentStop", "Interrupt"):
        try:
            h = ctypes.windll.kernel32.GetStdHandle(-11); n = wt.DWORD()
            ctypes.windll.kernel32.WriteFile(h, b"{}", 2, ctypes.byref(n), None)
        except Exception: pass
    os._exit(0)

def open_ui():
    import webbrowser; webbrowser.open(f"http://127.0.0.1:{PORT}/")

def already_running():
    import urllib.request
    try: urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/state", timeout=0.5).read(); return True
    except Exception: return False

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
def set_autostart(on):
    import winreg
    k = winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE)
    try:
        if on: winreg.SetValueEx(k, "Hi75Agent", 0, winreg.REG_SZ, f'"{sys.executable}" --background')
        else:
            try: winreg.DeleteValue(k, "Hi75Agent")
            except FileNotFoundError: pass
    finally: winreg.CloseKey(k)

def tray():
    try:
        import pystray
        from PIL import Image, ImageDraw
    except Exception as e:
        dbg(f"tray unavailable {e}"); return
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
    d.rounded_rectangle((4, 14, 60, 50), 8, fill=(40, 40, 58)); d.ellipse((40, 2, 62, 24), fill=(0, 255, 80))
    menu = pystray.Menu(pystray.MenuItem("打开设置 / Settings", lambda *_: open_ui(), default=True),
                        pystray.MenuItem("退出 / Quit", lambda icon, *_: (icon.stop(), STOP.set())))
    pystray.Icon("Hi75Agent", img, "Hi75 Vibe Coding 助手", menu).run()

def main():
    if len(sys.argv) >= 4 and sys.argv[1] == "--hook":
        run_hook(sys.argv[2], sys.argv[3])
    background = "--background" in sys.argv
    if already_running():
        if not background: open_ui()
        return
    load(); save_config(); ensure_hooks(); ensure_codex_keybindings()
    threading.Thread(target=VOLGUARD.run, daemon=True).start()
    lt = threading.Thread(target=light_loop, daemon=True); lt.start()
    threading.Thread(target=hook_thread, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    signal.signal(signal.SIGINT, lambda *_: STOP.set())
    signal.signal(signal.SIGTERM, lambda *_: STOP.set())
    print(f"Hi75 助手 v2 运行中 http://127.0.0.1:{PORT}  强度={LEVELS[S['level']]} 模式={S['mode']}")
    if FROZEN:
        try: set_autostart(CFG.get("autostart", True))
        except Exception as e: dbg(f"autostart {e}")
        if not background: open_ui()
        threading.Thread(target=tray, daemon=True).start()
    STOP.wait(); lt.join(timeout=3); os._exit(0)

if __name__ == "__main__":
    main()
