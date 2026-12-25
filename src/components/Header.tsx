import React from 'react';
import { t, useLang, toggleLang } from '../i18n';

interface HeaderProps {
  isConnected: boolean;
  modifiedCount: number;
}

export const Header: React.FC<HeaderProps> = ({ isConnected }) => {
  const lang = useLang();
  return (
    <header className="px-10 pt-8 pb-6 flex items-start justify-between bg-[#0a0a0a]">
      <div className="space-y-1">
        <p className="text-[10px] font-mono tracking-[0.25em] text-zinc-500 uppercase font-semibold">
          {t('机械键盘', 'Mech')}
        </p>
        <h1 className="text-5xl font-extrabold tracking-tight text-white">
          AULA F75
        </h1>
      </div>

      <div className="flex items-center gap-4 pt-2">
        <button
          type="button"
          onClick={toggleLang}
          title={t('切换到英文', 'Switch to Chinese')}
          aria-label={t('切换语言', 'Switch language')}
          className="px-2.5 py-1 rounded bg-[#181818] border border-[#2a2a2a] hover:border-[#383838] text-[11px] font-mono font-medium flex items-center gap-1 transition-all"
        >
          <span className={lang === 'zh' ? 'text-white font-bold' : 'text-zinc-500 hover:text-zinc-300'}>中文</span>
          <span className="text-zinc-600">/</span>
          <span className={lang === 'en' ? 'text-white font-bold' : 'text-zinc-500 hover:text-zinc-300'}>EN</span>
        </button>

        <div className="flex items-center gap-2">
          <div
            className={`w-2 h-2 rounded-full ${isConnected
              ? 'bg-emerald-400 shadow-[0_0_8px_#22c55e]'
              : 'bg-zinc-600'
              }`}
          />
          <span className="text-xs font-semibold text-zinc-400">
            {isConnected ? t('已连接', 'Connected') : t('未连接', 'Disconnected')}
          </span>
        </div>
      </div>
    </header>
  );
};
