"""Agent hook -> Hi75 守护进程. 用法: python hook.py <claude|codex> <Event>  (stdin 为 hook JSON)"""
import sys, json, urllib.request
agent = sys.argv[1] if len(sys.argv) > 1 else "claude"
event = sys.argv[2] if len(sys.argv) > 2 else ""
try:
    raw = sys.stdin.buffer.read() or b"{}"
    try: ev = json.loads(raw)
    except Exception: ev = {}
    if not isinstance(ev, dict): ev = {}
    ev["_agent"] = agent
    if event: ev.setdefault("hook_event_name", event)
    req = urllib.request.Request("http://127.0.0.1:7575/event", data=json.dumps(ev).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    urllib.request.urlopen(req, timeout=0.5).read()
except Exception:
    pass
# Codex 的 Stop / SubagentStop / Interrupt 要求 stdout 是 JSON
if agent == "codex" and event in ("Stop", "SubagentStop", "Interrupt"):
    try: sys.stdout.write("{}"); sys.stdout.flush()
    except Exception: pass
sys.exit(0)
