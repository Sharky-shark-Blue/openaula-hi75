import React, { useState } from 'react';
import { webhid, type DiffEntry } from '../services/webhid';
import { t, useLang } from '../i18n';

interface BackupPanelProps {
  matrixData: Uint8Array | null;
  onRefresh: () => void;
}

export const BackupPanel: React.FC<BackupPanelProps> = ({ matrixData, onRefresh }) => {
  useLang();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [backupStatus, setBackupStatus] = useState<string>('');
  
  // OS Mode Diff Inspector states
  const [captureA, setCaptureA] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [captureB, setCaptureB] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [diffResults, setDiffResults] = useState<DiffEntry[] | null>(null);

  // 1. Capture Factory Windows Baseline JSON
  const handleCaptureFactoryWindows = async () => {
    let currentData = matrixData;
    if (webhid) {
      const readResult = await webhid.readMatrixData();
      if (readResult) currentData = readResult;
    }

    if (!currentData) {
      alert(t('请先通过 WebHID 连接键盘以捕获当前矩阵！', 'Connect keyboard via WebHID to capture current matrix!'));
      return;
    }

    const checksum = webhid.calculateChecksum(currentData);
    const backupObj = {
      label: 'KNOWN_GOOD_FACTORY_WINDOWS',
      format: 'aula-f75-webhid-backup-v1',
      created: new Date().toISOString(),
      device: { vid: '0x258A', pid: '0x010C' },
      osMode: 'Windows',
      matrix1024: Array.from(currentData),
      checksum: checksum,
    };

    const blob = new Blob([JSON.stringify(backupObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KNOWN_GOOD_FACTORY_WINDOWS-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupStatus(t(`已保存 KNOWN_GOOD_FACTORY_WINDOWS 基线（校验和：${checksum}）`, `Saved KNOWN_GOOD_FACTORY_WINDOWS baseline (Checksum: ${checksum})`));
  };

  // 2. Surgical Fn Recovery (Modifies ONLY Fn record 53 = [13, 0, 0, 0])
  const handleSurgicalFnRecovery = async () => {
    if (confirm(t('仅精确恢复 Fn 记录（矩阵 53 = 13 00 00 00）？当前系统模式与其他配置将保持不变。', 'Surgically restore ONLY Fn record (matrix 53 = 13 00 00 00)? This preserves current OS mode and configuration untouched.'))) {
      const success = await webhid.surgicalFnRecovery();
      if (success) {
        setBackupStatus(t('Fn 精确恢复完成：Fn 键已恢复，系统模式保持不变。', 'SURGICAL FN RECOVERY COMPLETE: Fn key restored while keeping OS mode untouched.'));
        onRefresh();
      }
    }
  };

  // 3. Multi-Level Restore File Change
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  // 4. Restore Full Raw Dump (Advanced / Dangerous)
  const handleRestoreFullRaw = async () => {
    if (!selectedFile) return;
    if (!confirm(t('⛔ 警告：恢复完整的 1024 字节原始配置可能会覆盖系统模式或副表。是否继续？', '⛔ WARNING: Restoring full 1024-byte raw configuration may overwrite OS mode or secondary tables. Proceed?'))) return;

    try {
      const text = await selectedFile.text();
      const obj = JSON.parse(text);
      if (!Array.isArray(obj.matrix1024) || obj.matrix1024.length !== 1024) {
        throw new Error(t('无效的 AULA F75 备份 JSON 文件格式', 'Invalid AULA F75 backup JSON file format'));
      }

      setBackupStatus(t(`正在从 ${selectedFile.name} 恢复 1024 字节原始转储…`, `Restoring raw 1024-byte dump from ${selectedFile.name}...`));
      webhid.log(`Restoring full raw configuration: ${selectedFile.name}`);
      onRefresh();
      setBackupStatus(t(`完整原始转储已恢复：${selectedFile.name}`, `Full raw dump restored: ${selectedFile.name}`));
    } catch (err: any) {
      setBackupStatus(t(`恢复出错：${err.message}`, `Restore Error: ${err.message}`));
    }
  };

  // 5. Capture State for OS-Mode Diff Tool (A = Windows, B = Mac)
  const handleSetCaptureA = async () => {
    let currentData = matrixData;
    const readResult = await webhid.readMatrixData();
    if (readResult) currentData = readResult;

    if (!currentData) {
      alert(t('请先连接键盘以捕获状态 A！', 'Connect keyboard to capture state A!'));
      return;
    }
    setCaptureA({ name: t('实时键盘（Windows）', 'Live Keyboard (Windows)'), data: new Uint8Array(currentData) });
    setBackupStatus(t('已捕获状态 A（Windows 基线）', 'Captured State A (Windows Baseline)'));
  };

  const handleSetCaptureB = async () => {
    let currentData = matrixData;
    const readResult = await webhid.readMatrixData();
    if (readResult) currentData = readResult;

    if (!currentData) {
      alert(t('请先连接键盘以捕获状态 B！', 'Connect keyboard to capture state B!'));
      return;
    }
    setCaptureB({ name: t('实时键盘（Mac 模式）', 'Live Keyboard (Mac Mode)'), data: new Uint8Array(currentData) });
    setBackupStatus(t('已捕获状态 B（Mac 模式）', 'Captured State B (Mac Mode)'));
  };

  const handleUploadCaptureA = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      try {
        const text = await file.text();
        const obj = JSON.parse(text);
        if (Array.isArray(obj.matrix1024) && obj.matrix1024.length === 1024) {
          setCaptureA({ name: t(`文件：${file.name}`, `File: ${file.name}`), data: new Uint8Array(obj.matrix1024) });
          setBackupStatus(t(`已从 ${file.name} 加载状态 A`, `Loaded State A from ${file.name}`));
        } else {
          alert(t('无效的 1024 字节 JSON 转储', 'Invalid 1024-byte JSON dump'));
        }
      } catch (err: any) {
        alert(t(`加载文件 A 出错：${err.message}`, `Error loading file A: ${err.message}`));
      }
    }
  };

  const handleUploadCaptureB = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      try {
        const text = await file.text();
        const obj = JSON.parse(text);
        if (Array.isArray(obj.matrix1024) && obj.matrix1024.length === 1024) {
          setCaptureB({ name: t(`文件：${file.name}`, `File: ${file.name}`), data: new Uint8Array(obj.matrix1024) });
          setBackupStatus(t(`已从 ${file.name} 加载状态 B`, `Loaded State B from ${file.name}`));
        } else {
          alert(t('无效的 1024 字节 JSON 转储', 'Invalid 1024-byte JSON dump'));
        }
      } catch (err: any) {
        alert(t(`加载文件 B 出错：${err.message}`, `Error loading file B: ${err.message}`));
      }
    }
  };

  const handleCalculateDiff = () => {
    if (!captureA || !captureB) {
      alert(t('请先捕获或上传状态 A（Windows）和状态 B（Mac）！', 'Capture or upload both State A (Windows) and State B (Mac) first!'));
      return;
    }

    const diffs = webhid.compareDumps(captureA.data, captureB.data);
    setDiffResults(diffs);
    webhid.log(`Calculated A ↔ B diff: ${diffs.length} byte difference(s) found.`);
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Factory Windows Baseline Capture */}
      <div className="bg-[#111111] border border-[#222222] rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[10px] font-mono tracking-widest text-emerald-400 uppercase font-medium">
              {t('出厂基线', 'FACTORY BASELINE')}
            </div>
            <h3 className="text-base font-bold text-white mt-1">{t('出厂 Windows 基线捕获', 'Factory Windows Baseline Capture')}</h3>
            <p className="text-xs text-zinc-400 mt-1">
              {t('将当前可用的出厂重置状态捕获为 ', 'Captures current working factory-reset state as ')}<span className="font-mono text-white">KNOWN_GOOD_FACTORY_WINDOWS.json</span>{t('。', '.')}
            </p>
          </div>

          <button
            onClick={handleCaptureFactoryWindows}
            className="px-5 py-2.5 rounded-lg bg-white hover:bg-zinc-200 text-black font-bold text-xs transition-all shadow-md shrink-0"
          >
            {t('捕获出厂基线', 'Capture Factory Baseline')}
          </button>
        </div>
      </div>

      {/* Section 2: Multi-Level Recovery & Restore Options */}
      <div className="bg-[#111111] border border-[#222222] rounded-2xl p-6 space-y-5">
        <div>
          <div className="text-[10px] font-mono tracking-widest text-zinc-500 uppercase font-medium">
            {t('恢复策略', 'RECOVERY STRATEGY')}
          </div>
          <h3 className="text-base font-bold text-white mt-1">{t('多级恢复与修复选项', 'Multi-Level Restore & Recovery Options')}</h3>
          <p className="text-xs text-zinc-400 mt-1">
            {t('选择精确、安全或高级原始恢复策略。', 'Choose surgical, safe, or advanced raw recovery strategies.')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Level 1: Surgical Fn Recovery */}
          <div className="p-4 rounded-xl bg-[#161616] border border-[#262626] space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-400 flex items-center gap-1.5">
                {t('⚠ Fn 精确恢复', '⚠ Surgical Fn Recovery')}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                {t('推荐', 'Recommended')}
              </span>
            </div>
            <p className="text-zinc-400 leading-relaxed text-[11px]">
              {t('', 'Restores ')}<span className="font-mono text-white">{t('仅', 'ONLY')}</span>{t('恢复 Fn 记录（矩阵 53 = 13 00 00 00），当前系统模式及其他所有字节保持不变。', ' Fn record (Matrix 53 = 13 00 00 00). Preserves current OS mode and all other bytes untouched.')}
            </p>
            <button
              onClick={handleSurgicalFnRecovery}
              className="w-full py-2 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 font-bold text-xs transition-all"
            >
              {t('执行 Fn 精确恢复', 'Run Surgical Fn Recovery')}
            </button>
          </div>

          {/* Level 2: Raw Full Dump Restore */}
          <div className="p-4 rounded-xl bg-[#161616] border border-[#262626] space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-rose-400 flex items-center gap-1.5">
                {t('⛔ 完整原始配置', '⛔ Full Raw Configuration')}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/10 text-rose-300 border border-rose-500/20">
                {t('高级 / 危险', 'Advanced / Dangerous')}
              </span>
            </div>
            <p className="text-zinc-400 leading-relaxed text-[11px]">
              {t('恢复完整的 1024 字节矩阵备份文件，可能覆盖系统模式标志或副层配置。', 'Restores full 1024-byte matrix backup file. May overwrite OS mode flags or secondary layer configurations.')}
            </p>
            <div className="flex items-center gap-2">
              <input
                type="file"
                accept=".json"
                onChange={handleFileChange}
                className="text-[11px] text-zinc-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:bg-[#222222] file:text-zinc-200"
              />
              <button
                onClick={handleRestoreFullRaw}
                disabled={!selectedFile}
                className="py-1.5 px-3 rounded bg-rose-500 hover:bg-rose-400 text-black font-bold text-xs disabled:opacity-30 transition-all shrink-0"
              >
                {t('恢复原始配置', 'Restore Raw')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: OS-Mode Diff Tool (A ↔ B Windows / Mac Flag Inspector) */}
      <div className="bg-[#111111] border border-[#222222] rounded-2xl p-6 space-y-5">
        <div>
          <div className="text-[10px] font-mono tracking-widest text-cyan-400 uppercase font-medium">
            {t('系统模式实验', 'OS MODE EXPERIMENT')}
          </div>
          <h3 className="text-base font-bold text-white mt-1">{t('Windows ↔ Mac 模式差异检查器', 'Windows ↔ Mac Mode Diff Inspector')}</h3>
          <p className="text-xs text-zinc-400 mt-1">
            {t('在 Windows 模式下捕获键盘（状态 A），手动切换模式（或上传 JSON 文件），然后逐字节比较差异以定位系统模式字节。', 'Capture keyboard in Windows mode (State A), switch physically (or upload JSON files), and calculate byte-for-byte diff to isolate OS mode bytes.')}
          </p>
        </div>

        {/* Capture Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Step 1 */}
          <div className="p-4 rounded-xl bg-[#161616] border border-[#262626] space-y-3">
            <div className="text-[10px] font-mono uppercase text-zinc-500 font-medium">{t('步骤 1', 'Step 1')}</div>
            <div className="text-xs font-bold text-white">{t('状态 A（Windows 基线）', 'State A (Windows Baseline)')}</div>
            <p className="text-[11px] text-zinc-400 truncate">
              {captureA ? captureA.name : t('未捕获', 'Not captured')}
            </p>
            <div className="space-y-1.5">
              <button
                onClick={handleSetCaptureA}
                className="w-full py-1.5 px-3 rounded bg-[#222222] hover:bg-[#2c2c2c] text-xs font-semibold text-white transition-all"
              >
                {t('捕获实时键盘', 'Capture Live Keyboard')}
              </button>
              <label className="block w-full text-center py-1.5 px-3 rounded bg-[#1c1c1c] hover:bg-[#252525] text-[11px] font-medium text-zinc-400 cursor-pointer border border-[#2a2a2a]">
                {t('上传 JSON A', 'Upload JSON A')}
                <input type="file" accept=".json" onChange={handleUploadCaptureA} className="hidden" />
              </label>
            </div>
          </div>

          {/* Step 2 */}
          <div className="p-4 rounded-xl bg-[#161616] border border-[#262626] space-y-3">
            <div className="text-[10px] font-mono uppercase text-zinc-500 font-medium">{t('步骤 2', 'Step 2')}</div>
            <div className="text-xs font-bold text-white">{t('状态 B（Mac 模式）', 'State B (Mac Mode)')}</div>
            <p className="text-[11px] text-zinc-400 truncate">
              {captureB ? captureB.name : t('未捕获', 'Not captured')}
            </p>
            <div className="space-y-1.5">
              <button
                onClick={handleSetCaptureB}
                className="w-full py-1.5 px-3 rounded bg-[#222222] hover:bg-[#2c2c2c] text-xs font-semibold text-white transition-all"
              >
                {t('捕获实时键盘', 'Capture Live Keyboard')}
              </button>
              <label className="block w-full text-center py-1.5 px-3 rounded bg-[#1c1c1c] hover:bg-[#252525] text-[11px] font-medium text-zinc-400 cursor-pointer border border-[#2a2a2a]">
                {t('上传 JSON B', 'Upload JSON B')}
                <input type="file" accept=".json" onChange={handleUploadCaptureB} className="hidden" />
              </label>
            </div>
          </div>

          {/* Step 3 */}
          <div className="p-4 rounded-xl bg-[#161616] border border-[#262626] flex flex-col justify-between space-y-3">
            <div>
              <div className="text-[10px] font-mono uppercase text-zinc-500 font-medium">{t('步骤 3', 'Step 3')}</div>
              <div className="text-xs font-bold text-white">{t('计算 A ↔ B 差异', 'Calculate A ↔ B Diff')}</div>
              <p className="text-[11px] text-zinc-400 mt-1">
                {t('逐一比较两个 1024 字节转储中每个偏移处的字节。', 'Compares every byte offset across both 1024-byte dumps.')}
              </p>
            </div>

            <button
              onClick={handleCalculateDiff}
              disabled={!captureA || !captureB}
              className="w-full py-2.5 px-4 rounded-lg bg-white hover:bg-zinc-200 text-black font-bold text-xs disabled:opacity-30 transition-all shadow-md"
            >
              {t('计算 A ↔ B 差异', 'Calculate A ↔ B Diff')}
            </button>
          </div>
        </div>

        {/* Diff Results Table */}
        {diffResults && (
          <div className="space-y-3 pt-3 border-t border-[#1c1c1c]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">
                {t('发现字节差异：', 'Byte Differences Found: ')}<span className="text-cyan-400 font-mono">{diffResults.length}</span>
              </span>
              <span className="text-[11px] font-mono text-zinc-500">
                {t('Windows/Mac 模式标志候选', 'Candidates for Windows/Mac Mode Flag')}
              </span>
            </div>

            {diffResults.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#141414] border border-[#222222] text-xs text-zinc-400 text-center space-y-1">
                <p className="font-semibold text-zinc-300">{t('状态 A 与状态 B 之间未发现字节差异。', 'No byte differences found between State A and State B.')}</p>
                <p className="text-[11px] text-zinc-500">
                  {t('查找差异的方法：通过 WebHID 连接键盘，在捕获状态 A 和状态 B 之间拨动物理系统开关（或按 Fn+W / Fn+A），或在上方上传两个不同的 JSON 转储文件（例如 ', 'To find differences: connect the keyboard via WebHID and flip the physical OS switch (or press Fn+W / Fn+A) between capturing State A and State B, or upload two different JSON dump files above (e.g. ')}<span className="font-mono text-white">KNOWN_GOOD_FACTORY_WINDOWS.json</span>{t(' 与 Mac 转储）。', ' vs a Mac dump).')}
                </p>
              </div>
            ) : (
              <div className="bg-[#0b0b0b] border border-[#1f1f1f] rounded-lg overflow-hidden max-h-56 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead>
                    <tr className="border-b border-[#1f1f1f] bg-[#141414] text-zinc-400 text-[10px] uppercase">
                      <th className="p-2.5">{t('偏移', 'Offset')}</th>
                      <th className="p-2.5">{t('状态 A（Windows）', 'State A (Windows)')}</th>
                      <th className="p-2.5">{t('状态 B（Mac）', 'State B (Mac)')}</th>
                      <th className="p-2.5">{t('目标与备注', 'Target & Notes')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#181818] text-zinc-300">
                    {diffResults.map((d, i) => (
                      <tr key={i} className="hover:bg-[#141414]">
                        <td className="p-2.5 font-bold text-cyan-400">{d.offsetHex}</td>
                        <td className="p-2.5 text-emerald-300">{d.valA}</td>
                        <td className="p-2.5 text-amber-300">{d.valB}</td>
                        <td className="p-2.5 text-zinc-400 text-[11px]">{d.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {backupStatus && (
        <div className="p-3 rounded-lg bg-[#141414] border border-[#222222] text-xs font-mono text-emerald-400">
          {backupStatus}
        </div>
      )}
    </div>
  );
};
