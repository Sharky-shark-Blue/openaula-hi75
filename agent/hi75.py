"""Hi75 RGB (258A:010C, model 0x9B) per-key light driver. Protocol from openaula / hi75-konfigurator."""
import hid, time

VID, PID = 0x258A, 0x010C
IDENTITY = bytes.fromhex("03000000009b")
# LED index per key name (from LEOBOG ONE KB.ini via hi75-konfigurator)
LED = {"Esc":0,"F1":12,"F2":18,"F3":24,"F4":30,"F5":36,"F6":42,"F7":48,"F8":54,"F9":60,"F10":66,"F11":72,"F12":78,
       "`":1,"1":7,"2":13,"3":19,"4":25,"5":31,"6":37,"7":43,"8":49,"9":55,"0":61,"-":67,"=":73,"Backspace":79,"Delete":85,
       "Tab":2,"Q":8,"W":14,"E":20,"R":26,"T":32,"Y":38,"U":44,"I":50,"O":56,"P":62,"[":68,"]":74,"\\":80,"End":86,
       "CapsLock":3,"A":9,"S":15,"D":21,"F":27,"G":33,"H":39,"J":45,"K":51,"L":57,";":63,"'":69,"Enter":81,"PgUp":87,
       "LShift":4,"Z":10,"X":16,"C":22,"V":28,"B":34,"N":40,"M":46,",":52,".":58,"/":64,"RShift":70,"Up":82,"PgDn":88,
       "LCtrl":5,"LWin":11,"LAlt":17,"Space":35,"RAlt":53,"FN":59,"RCtrl":65,"Left":77,"Down":83,"Right":89,"Wheel":84}
FROW = ["F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"]
NUMROW = ["1","2","3","4","5","6","7","8","9","0"]

class Hi75:
    def __init__(self):
        self.h = None
        for d in hid.enumerate(VID, PID):
            if d["usage_page"] != 0xFF00: continue
            h = hid.device()
            try:
                h.open_path(d["path"])
                self.h = h
                if self.read(0x02, 0x01, 6) == IDENTITY: break
            except Exception:
                pass
            try: h.close()
            except Exception: pass
            self.h = None
        if not self.h: raise RuntimeError("Hi75 RGB (0x9B) config interface not found")

    def _send(self, cmd, sub=0, pages=1, page=0, length=0, payload=b""):
        pkt = bytearray(520); pkt[0] = 0x06
        pkt[1], pkt[2], pkt[4], pkt[5] = cmd, sub, pages, page
        pkt[6], pkt[7] = length & 0xFF, (length >> 8) & 0xFF
        pkt[8:8+len(payload)] = payload
        self.h.send_feature_report(bytes(pkt))

    def read(self, cmd, sub, length):
        time.sleep(0.02); self._send(cmd | 0x80, sub, 1, 0, length); time.sleep(0.02)
        r = bytes(self.h.get_feature_report(0x06, 520))
        if r[0] == 0x06 and r[1] == (cmd | 0x80): r = r[1:]
        if r[0] != (cmd | 0x80): raise RuntimeError("bad reply " + r[:8].hex())
        return r[7:7+length]

    def read_config(self):
        c = self.read(0x04, 0, 0x80)
        if c[0x7E:0x80] != b"\x5a\xa5": raise RuntimeError("bad config signature")
        return c

    def write_config(self, cfg):
        time.sleep(0.02); self._send(0x04, 0, 1, 0, 0x80, cfg); time.sleep(0.1)

    def enter_custom(self):
        """Switch to custom per-key effect once (writes config). Returns original config for restore."""
        orig = bytearray(self.read_config())
        if orig[0x09] == 0x01 or orig[0x0A] in (0x12, 0x15):   # 已是自定义(或旧版错误值) -> 还原时回到出厂 drift 灯效
            orig[0x09], orig[0x0A] = 0x00, 0x0B
        c = bytearray(orig); c[0x09] = 0x00; c[0x0A] = 0x01   # 静态灯效作底, 上面叠 0x08 实时帧 (不写闪存, 不闪)
        self.write_config(bytes(c)); time.sleep(0.2)
        self._custom_cfg = bytes(c); self._last_planar = None; self._last_planar_t = 0.0
        return bytes(orig)

    def store(self, colors):
        p = bytearray(512)
        for i, (r, g, b) in colors.items():
            if 0 <= i < 122: p[i], p[126+i], p[252+i] = r, g, b
        self._send(0x06, 0, 1, 0, 0x17A, bytes(p)); time.sleep(0.05)

    def frame(self, colors):
        """colors: dict led_index -> (r,g,b). 0x08 实时帧: 不存储, 需持续发送."""
        d = bytearray(512)
        for i, (r, g, b) in colors.items():
            if 0 <= i < 122: d[i*3:i*3+3] = bytes((r, g, b))
        self._send(0x08, 0, 1, 0, 0x17A, bytes(d))
        return True

    def close(self):
        if self.h: self.h.close()

if __name__ == "__main__":
    import sys
    kb = Hi75()
    orig = kb.read_config()
    open("config_backup.bin", "wb").write(orig)
    print("identity ok, config backed up:", orig[:16].hex())
    if "--readonly" in sys.argv: kb.close(); sys.exit()
    kb.enter_custom()
    base = {i: (0, 0, 40) for i in LED.values()}       # dim blue = thinking
    try:
        for step in range(13):
            f = dict(base)
            for k in FROW[:step]: f[LED[k]] = (0, 255, 80)  # progress
            kb.frame(f); time.sleep(0.4)
        kb.frame({i: (0, 255, 0) for i in LED.values()}); time.sleep(1.5)  # done
    finally:
        kb.write_config(orig)   # restore original effect
        kb.close()
        print("restored original lighting")
