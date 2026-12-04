import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ChangelogEntry {
  version: string;
  date: string;
  items: string[];
}

const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: 'V0.2',
    date: '26/12/4',
    items: [
      '增加 常用分類: 加油站、系統商店、交易所',
      '高速公路出口路牌預設開啟、一般道路路口路牌預設關閉',
      '設定增加設定: 鎖定北方or顯示目前位置與朝向',
      '增加小小的指北針',
      '新增格魯卡縣',
      '修改費雪縣部分繪製錯誤',
    ],
  },
  {
    version: 'V0.11',
    date: '26/12/3',
    items: ['修改UI', '改善導航邏輯', '清除路線'],
  },
  {
    version: 'V0.1',
    date: '26/12/3',
    items: [
      '新增金山市、青野縣、岡佐縣、費雪縣(除了上冶)',
      '增加載具選擇',
      '改善導航誤判問題',
      '改善模擬導航速度過快問題',
      '增加主頁面',
    ],
  },
  {
    version: 'V0.01-0.05',
    date: '26/12/2',
    items: ['新增斯和府', '增加模擬導航'],
  },
];

interface ChangelogModalProps {
  open: boolean;
  onClose: () => void;
}

export const ChangelogModal: React.FC<ChangelogModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="changelog-modal-title"
    >
      <div
        className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2
            id="changelog-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            更新日誌
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="關閉更新日誌"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
          {CHANGELOG_ENTRIES.map((entry, idx) => (
            <section
              key={entry.version}
              className={idx === 0 ? 'pb-5' : 'pt-5 pb-1'}
            >
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-mono-num text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {entry.version}
                </h3>
                <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                  {entry.date}
                </span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {entry.items.map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <span className="text-slate-400 dark:text-slate-500 select-none">•</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
