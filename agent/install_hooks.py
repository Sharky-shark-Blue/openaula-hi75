"""把 hook.py 加进 ~/.claude/settings.json (先备份, 不动已有的 hooks)"""
import json, os, shutil, sys, time
p = os.path.expanduser("~/.claude/settings.json")
hook = os.path.join(os.path.dirname(os.path.abspath(__file__)), "hook.py").replace("\\", "/")
cmd = f'pythonw "{hook}"' if "--pythonw" in sys.argv else f'python "{hook}"'
events = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd"]
cfg = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}
if os.path.exists(p):
    shutil.copy(p, p + f".bak-hi75-{time.strftime('%Y%m%d%H%M%S')}")
hooks = cfg.setdefault("hooks", {})
for ev in events:
    groups = hooks.setdefault(ev, [])
    if any("hi75-agent/hook.py" in h.get("command", "") for g in groups for h in g.get("hooks", [])):
        continue
    entry = {"hooks": [{"type": "command", "command": cmd, "timeout": 2}]}
    if ev in ("PreToolUse", "PostToolUse"): entry["matcher"] = "*"
    groups.append(entry)
json.dump(cfg, open(p, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
print("hooks 已写入", p, "->", cmd)
