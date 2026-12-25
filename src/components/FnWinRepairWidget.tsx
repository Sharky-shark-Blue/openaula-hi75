import React, { useState } from 'react';
import { webhid } from '../services/webhid';
import { Wrench, Key, RefreshCw, AlertTriangle, Command } from 'lucide-react';
import { t, useLang } from '../i18n';

interface FnWinRepairWidgetProps {
  onRefresh?: () => void;
}

export const FnWinRepairWidget: React.FC<FnWinRepairWidgetProps> = ({ onRefresh }) => {
  useLang();
  const [statusMsg, setStatusMsg] = useState<string>('');

  // 1. Fix Windows Key (Matrix 11 -> 0xE3 [0, 0x08, 0, 0])
  const handleFixWinKey = async () => {
    setStatusMsg(t('正在将 Windows 键（矩阵 11）重置为左 Win（0xE3）…', 'Resetting Windows key (Matrix 11) to Left Win (0xE3)...'));
    const success = await webhid.writeKeyRemap(11, 0xE3);
    if (success) {
      setStatusMsg(t('✓ Windows 键已恢复（矩阵 11 -> 左 Win 0xE3）。如仍无响应，请在键盘上按 Fn + Win 关闭硬件 Win 锁！', '✓ Windows key restored (Matrix 11 -> Left Win 0xE3). If still unresponsive, press Fn + Win on physical keyboard to turn off hardware Win Lock!'));
      if (onRefresh) onRefresh();
    } else {
      setStatusMsg(t('❌ 写入 Windows 键改键失败。', '❌ Failed to write Windows key remap.'));
    }
  };

  // 2. Restore Fn Key (Matrix 53 -> 0xFF [13, 0, 0, 0])
  const handleRestoreFnKey = async () => {
    setStatusMsg(t('正在精确修复 Fn 键（矩阵 53 -> 13 00 00 00）…', 'Surgically restoring Fn key (Matrix 53 -> 13 00 00 00)...'));
    const success = await webhid.surgicalFnRecovery();
    if (success) {
      setStatusMsg(t('✓ Fn 键已精确修复（矩阵 53 -> [13, 0, 0, 0]）！', '✓ Fn key surgically restored (Matrix 53 -> [13, 0, 0, 0])!'));
      if (onRefresh) onRefresh();
    } else {
      setStatusMsg(t('❌ Fn 键修复失败。', '❌ Failed to restore Fn key.'));
    }
  };

  // 3. Reset Win & Alt Keys (Matrix 11 -> 0xE3, Matrix 17 -> 0xE2)
  const handleResetWinAlt = async () => {
    setStatusMsg(t('正在将 Win（矩阵 11）和左 Alt（矩阵 17）恢复为出厂默认…', 'Resetting Win (Matrix 11) and LAlt (Matrix 17) to factory defaults...'));
    const winOk = await webhid.writeKeyRemap(11, 0xE3);
    const altOk = await webhid.writeKeyRemap(17, 0xE2);
    if (winOk && altOk) {
      setStatusMsg(t('✓ Windows（0xE3）和左 Alt（0xE2）已恢复出厂默认！如 Win/Alt 仍像是被交换，请在键盘上按 Fn + W 切回 Windows 模式。', '✓ Windows (0xE3) & Left Alt (0xE2) reset to factory defaults! If Win/Alt still feel swapped, press Fn + W on your keyboard to switch back to Windows Mode.'));
      if (onRefresh) onRefresh();
    }
  };

  return (
    <div className="bg-[#111111] border border-[#222222] rounded-2xl p-6 space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Wrench className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-mono tracking-widest text-amber-400 uppercase font-medium">
              {t('硬件修复工具箱', 'HARDWARE REPAIR TOOLKIT')}
            </div>
            <h3 className="text-base font-bold text-white mt-0.5">{t('Fn 与 Windows 键快速修复', 'Fn & Windows Key Quick Repair')}</h3>
          </div>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
          {t('精确修复', 'Surgical Repair')}
        </span>
      </div>

      <p className="text-xs text-zinc-400 leading-relaxed">
        {t('快速解决 AULA F75 常见的 Fn/Win 问题（误开 Win 锁、Fn 键损坏或 Mac 模式键位互换）。', 'Quick solutions for common AULA F75 Fn/Win issues (accidental Win Lock, corrupted Fn key, or Mac mode swaps).')}
      </p>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Fix 1: Unlock Windows Key */}
        <button
          onClick={handleFixWinKey}
          className="p-4 rounded-xl bg-[#161616] hover:bg-[#1f1f1f] border border-[#262626] hover:border-amber-500/40 text-left transition-all space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-xs text-white group-hover:text-amber-300 flex items-center gap-1.5">
              <Command className="w-3.5 h-3.5 text-amber-400" />
              {t('重置 Win 键', 'Reset Win Key')}
            </span>
            <span className="text-[10px] font-mono text-zinc-500">{t('矩阵 #11', 'Matrix #11')}</span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-tight">
            {t('将 Windows 键映射重置为左 Win（', 'Resets Windows key mapping to Left Win (')}<span className="font-mono text-white">0xE3</span>{t('）。', ').')}
          </p>
        </button>

        {/* Fix 2: Restore Fn Key */}
        <button
          onClick={handleRestoreFnKey}
          className="p-4 rounded-xl bg-[#161616] hover:bg-[#1f1f1f] border border-[#262626] hover:border-amber-500/40 text-left transition-all space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-xs text-white group-hover:text-amber-300 flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5 text-indigo-400" />
              {t('修复 Fn 键', 'Restore Fn Key')}
            </span>
            <span className="text-[10px] font-mono text-zinc-500">{t('矩阵 #53', 'Matrix #53')}</span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-tight">
            {t('将物理 Fn 键精确恢复为 ', 'Surgically restores physical Fn key to ')}<span className="font-mono text-white">13 00 00 00</span>{t('。', '.')}
          </p>
        </button>

        {/* Fix 3: Reset Win/Alt Swaps */}
        <button
          onClick={handleResetWinAlt}
          className="p-4 rounded-xl bg-[#161616] hover:bg-[#1f1f1f] border border-[#262626] hover:border-amber-500/40 text-left transition-all space-y-2 group"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-xs text-white group-hover:text-amber-300 flex items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
              {t('恢复 Win 与 Alt 默认', 'Reset Win & Alt Defaults')}
            </span>
            <span className="text-[10px] font-mono text-zinc-500">#11 & #17</span>
          </div>
          <p className="text-[11px] text-zinc-400 leading-tight">
            {t('将 Win 和左 Alt 同时恢复为标准出厂映射。', 'Resets both Win and Left Alt to standard factory mappings.')}
          </p>
        </button>
      </div>

      {/* Hardware Shortcut Tips */}
      <div className="bg-[#0d0d0d] border border-[#1a1a1a] rounded-xl p-3.5 flex items-center justify-between text-[11px] text-zinc-400">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong className="text-zinc-200">{t('硬件快捷键指南：', 'Hardware Shortcut Guides:')}</strong>
            <br />
            &bull; <span className="font-mono text-amber-300">Fn + Win</span> = {t('开启/关闭 Windows 键锁定。', 'Toggle Windows Key Lock ON/OFF.')}
            <br />
            &bull; <span className="font-mono text-cyan-300">Fn + W</span> = {t('在 Windows 模式与 Mac 模式之间切换。', 'Switch between Windows Mode and Mac Mode.')}
          </span>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-[#141414] border border-[#222222] text-xs font-mono text-emerald-400">
          {statusMsg}
        </div>
      )}
    </div>
  );
};
