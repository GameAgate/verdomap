import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, MessageSquarePlus, X } from 'lucide-react';

type FeedbackCategory = '道路' | '分區' | '景點';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  defaultLocation?: string;
  defaultMcId?: string;
}

const DISCORD_REPORT_URL =
  'https://discord.com/channels/1260570673852452974/1578784987694760037';

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  open,
  onClose,
  defaultLocation = '',
  defaultMcId = '',
}) => {
  const [category, setCategory] = useState<FeedbackCategory>('道路');
  const [locationText, setLocationText] = useState(defaultLocation);
  const [summaryText, setSummaryText] = useState('');
  const [mcIdText, setMcIdText] = useState(defaultMcId);
  const [formattedResult, setFormattedResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocationText(defaultLocation);
    if (defaultMcId) setMcIdText(defaultMcId);
    setFormattedResult(null);
    setCopied(false);
    setErrorMsg(null);
  }, [defaultLocation, defaultMcId, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  if (!open) return null;

  const copyText = async (text: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationText.trim()) {
      setErrorMsg('請填寫地點（座標或道路、分區、景點名稱）');
      return;
    }
    if (!summaryText.trim()) {
      setErrorMsg('請簡述要新增或勘誤的內容');
      return;
    }
    if (!mcIdText.trim()) {
      setErrorMsg('請填寫您的 MC ID');
      return;
    }

    setErrorMsg(null);
    const compiled = [
      '【維爾多地圖 回報／勘誤】',
      `勘誤類別：${category}`,
      `地點：${locationText.trim()}`,
      `簡述內容：${summaryText.trim()}`,
      `MC ID：${mcIdText.trim()}`,
    ].join('\n');

    setFormattedResult(compiled);
    void copyText(compiled);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="feedback-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              回饋表單（新增地點／勘誤）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="關閉回饋表單"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[78vh] overflow-y-auto custom-scrollbar">
          {!formattedResult ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  勘誤類別
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['道路', '分區', '景點'] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCategory(item)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        category === item
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  地點（座標或道路、分區、景點名稱）
                </label>
                <input
                  type="text"
                  value={locationText}
                  onChange={(e) => setLocationText(e.target.value)}
                  placeholder="例：(-1240, 3150) 或 斯和大道／金山交易所"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  簡述內容
                </label>
                <textarea
                  rows={3}
                  value={summaryText}
                  onChange={(e) => setSummaryText(e.target.value)}
                  placeholder="請簡述道路缺漏、名稱勘誤、新增商店或景點資訊..."
                  className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  MC ID
                </label>
                <input
                  type="text"
                  value={mcIdText}
                  onChange={(e) => setMcIdText(e.target.value)}
                  placeholder="請輸入您的 Minecraft ID"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              {errorMsg && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                送出並整理文字
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-blue-50 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800 p-3.5 text-xs text-blue-900 dark:text-blue-100 leading-relaxed">
                <p className="font-semibold">
                  將此文字複製到維爾多交通建設公會討論串-回報區
                </p>
                <a
                  href={DISCORD_REPORT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 underline break-all font-medium"
                >
                  <span>前往維爾多交通建設公會討論串-回報區</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>

              <pre className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words font-sans leading-relaxed">
                {formattedResult}
              </pre>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyText(formattedResult)}
                  className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? '已複製回報文字' : '複製整理文字'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormattedResult(null)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium cursor-pointer"
                >
                  重新填寫
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
