import React from 'react';
import { ArrowLeftRight, Check, Sliders, Gamepad2, Apple } from 'lucide-react';
import { t, useLang } from '../i18n';

interface ProfilesProps {
  onSwapWinAlt: () => void;
  onResetAll: () => void;
}

export const Profiles: React.FC<ProfilesProps> = ({ onSwapWinAlt, onResetAll }) => {
  useLang();
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white">{t('预设布局配置档', 'Preset Layout Profiles')}</h2>
          <p className="text-xs text-slate-400">{t('一键应用常用键盘映射与操作系统预设。', 'One-click presets for common keyboard mappings and operating systems.')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Preset 1: Default ANSI */}
        <div className="bg-[#11131b] border border-[#1e2330] rounded-2xl p-5 space-y-4 hover:border-slate-500 transition-all">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">{t('出厂默认 ANSI', 'Default Factory ANSI')}</h3>
            <p className="text-xs text-slate-400 mt-1">{t('与 F75 出厂矩阵一致的标准 QWERTY 布局。', 'Standard QWERTY layout matching factory stock F75 matrix.')}</p>
          </div>
          <button
            onClick={onResetAll}
            className="w-full py-2 px-3 rounded-xl bg-[#171b26] hover:bg-[#202636] border border-[#283042] text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 transition-all"
          >
            <Check className="w-3.5 h-3.5 text-cyan-400" />
            {t('应用出厂默认', 'Apply Factory Default')}
          </button>
        </div>

        {/* Preset 2: Mac Mode (Swapped Win & Alt) */}
        <div className="bg-[#11131b] border border-[#1e2330] rounded-2xl p-5 space-y-4 hover:border-slate-500 transition-all">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
            <Apple className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">{t('macOS 修饰键布局', 'Mac OS Modifier Layout')}</h3>
            <p className="text-xs text-slate-400 mt-1">{t('交换 Win（GUI）与 Alt 键，以匹配 macOS 的 Command / Option 位置。', 'Swaps Win (GUI) and Alt keys for macOS Command / Option positioning.')}</p>
          </div>
          <button
            onClick={onSwapWinAlt}
            className="w-full py-2 px-3 rounded-xl bg-[#171b26] hover:bg-[#202636] border border-[#283042] text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 transition-all"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-400" />
            {t('交换 Win 与 Alt', 'Swap Win & Alt')}
          </button>
        </div>

        {/* Preset 3: Gaming Profile */}
        <div className="bg-[#11131b] border border-[#1e2330] rounded-2xl p-5 space-y-4 hover:border-slate-500 transition-all">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">{t('游戏 WASD 优化', 'Gaming WASD Optimizations')}</h3>
            <p className="text-xs text-slate-400 mt-1">{t('游戏时禁用 Windows 键，防止误触最小化。', 'Disables Windows key during game sessions to prevent accidental minimizes.')}</p>
          </div>
          <button
            onClick={() => alert(t('已启用 Windows 键锁定！', 'Windows Key Lock enabled!'))}
            className="w-full py-2 px-3 rounded-xl bg-[#171b26] hover:bg-[#202636] border border-[#283042] text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 transition-all"
          >
            <Check className="w-3.5 h-3.5 text-emerald-400" />
            {t('切换游戏锁定', 'Toggle Game Lock')}
          </button>
        </div>
      </div>
    </div>
  );
};
