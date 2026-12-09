import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';

interface ChangelogSection {
  heading: string;
  items: string[];
}

interface ChangelogEntry {
  version: string;
  date: string;
  items?: string[];
  sections?: ChangelogSection[];
}

const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: 'V1.1f',
    date: '26/12/9',
    sections: [
      {
        heading: '1. 地圖製作者後台與身份組系統',
        items: [
          '原「管理員」與後台全面更名為「地圖製作者」與「地圖製作者後台」。',
          '新增「留言紀錄」管理分頁，地圖製作者可直接檢視全地圖所有玩家的留言地點、內容與時間，並支援搜尋與刪除管理。',
          '開放地圖製作者於帳號管理中為一般玩家授予身份組徽章：一級行政首長、二級行政首長、服主、伺服器管理員。',
        ],
      },
      {
        heading: '2. 留言防濫發保護機制',
        items: [
          '新增留言頻率防護：同一帳號於 3 分鐘內留言超過 7 次將視為濫發訊息，系統會自動冷卻該使用者 2 分鐘並顯示倒數計時。',
        ],
      },
    ],
  },
  {
    version: 'V1.1e',
    date: '26/12/9',
    sections: [
      {
        heading: '1. 管理員後台修正',
        items: [
          '修正管理員後台「帳號管理」分頁無法讀取已註冊玩家帳號清單的資料庫權限問題。',
        ],
      },
    ],
  },
  {
    version: 'V1.1d',
    date: '26/12/9',
    sections: [
      {
        heading: '1. 地圖互動與視覺調整',
        items: [
          '移除地圖縮放至最大總覽尺度時的灰色向量面積，保留清爽的幹線與分區圖標總覽。',
          '新增自由旋轉地圖手勢：電腦版按住滑鼠右鍵拖曳即可旋轉地圖，手機版支援雙指旋轉與縮放。',
        ],
      },
      {
        heading: '2. 導航步驟與系統設定調整',
        items: [
          '極簡化導航步驟清單：僅顯示左轉、直走、右轉等方向圖標搭配道路名稱或高速公路盾牌（含上下交流道）。',
          '系統預設調整：「停靠站新增」預設為關閉，「地圖朝向」預設為顯示位置與朝向。',
          '設定頁面中的「地圖資料庫」管理區段僅對管理員帳號顯示。',
        ],
      },
    ],
  },
  {
    version: 'V1.1c',
    date: '26/12/9',
    sections: [
      {
        heading: '1. 社群說明與介面優化',
        items: [
          '每個地點限制最多由一位玩家撰寫一則地點說明，避免重複資訊干擾閱讀。',
          '全面簡化與美化路線導航資訊卡、次要操作列與轉彎指引步驟，重點時間與距離更一目了然。',
          '重新設計系統設定視窗，採用分段切換列與分組開關清單，版面更清爽直覺。',
        ],
      },
      {
        heading: '2. 地圖縮放分級與分區圖標化',
        items: [
          '優化地圖縮放載入順序：縮小至大範圍視野時先載入主要道路、部分分區與重要景點；繼續縮小至總覽尺度時顯示全部分區。',
          '將所有分區改以專用圖標標示，並保留灰色向量面積描繪分區與聚落範圍。',
        ],
      },
    ],
  },
  {
    version: 'V1.1b',
    date: '26/12/9',
    sections: [
      {
        heading: '1. 功能與介面升級',
        items: [
          '主頁面副標題調整為「高管處版權所有」，並新增「如何使用」圖文教學指南，快速掌握搜尋、載具、路牌與社群功能。',
          '優化高速公路路線配色為更柔和協調的鈷藍色，避免與海洋水域及導航藍線視覺混雜。',
          '開放所有玩家於地點「導航」分頁自由新增地點補充說明，並自動標註撰寫者名稱。',
          '新增多語系切換功能（繁體中文預設／簡體中文／English），可於系統設定即時切換。',
        ],
      },
    ],
  },
  {
    version: 'V1.1a',
    date: '26/12/8',
    sections: [
      {
        heading: '1. 介面與品牌升級',
        items: [
          '正式更名為「維爾多導航」，並全面優化主頁面視覺排版與快速入口體驗。',
          '簡化地點操作列，保留座標與 /tp 指令複製、書籤收藏並精簡為純圖標按鈕。',
          '地點詳細資訊卡分拆為「導航」、「評論」、「照片」三個獨立分頁，並支援評論列表順暢上下滑動。',
          '地點選擇卡片不再顯示所在縣市，載具選擇欄簡化為直覺純圖標切換列。',
        ],
      },
      {
        heading: '2. 地圖效能與導航修正',
        items: [
          '縮小至大尺度檢視時改以省資源的灰色向量面積標示各市區聚落，取消模糊點陣運算並清晰保留國道與縣道。',
          '修正設定起點後誤觸自動填入終點的問題，讓路線規劃更可控。',
        ],
      },
    ],
  },
  {
    version: 'V1.1',
    date: '26/12/8',
    sections: [
      {
        heading: '1. 地圖與縮放顯示優化',
        items: [
          '更新至最新地圖資料庫（含賽道圖層與最新路網資訊）。',
          '新增「縮小畫面隱藏部分標示」開關，縮小視野時自動隱藏次要地標與一般街道路名以維持版面清晰。',
          '縮小至最大尺度時，將一般街道與建築模糊化處理，僅清晰呈現國道與縣道幹線。',
        ],
      },
      {
        heading: '2. 導航與介面改善',
        items: [
          '選擇傳送優先時，可直接傳送至鄰近目的地的傳送廳，不須先從起點移動至傳送廳。',
          '設定起點後不再自動填入終點，操作更精準直覺。',
          '優化手機版按鈕間距避免重疊，並修正模擬導航期間電腦版介面置中對齊。',
          '移除迷你雷達模式，維持完整清晰的地圖操控介面。',
        ],
      },
      {
        heading: '3. 社群互動與回報工具',
        items: [
          '新增玩家帳號登入與註冊（使用 MC ID 與 3 位數密碼，自動記憶登入狀態）。',
          '特定地點支援星等評分、公開上傳實景照片，並附設評論與照片檢舉機制。',
          '新增道路、分區與景點勘誤回饋表單，可一鍵複製格式文字前往公會討論串回報。',
        ],
      },
    ],
  },
  {
    version: 'V1.0',
    date: '26/12/4',
    sections: [
      {
        heading: '1. 地圖視覺與路網升級',
        items: [
          '高架橋分層：支援顯示 elevation: 1 高架路段，並加入立體陰影與浮起效果，讓複雜立體交叉路口一目了然。',
          '地下道動態顯示：可於設定開啟地面行駛時自動隱藏地下道以保持畫面清爽；一旦導航或玩家座標進入地下道區段，地面道路將自動淡化，地下道與地下設施隨即高亮浮現。',
          '國道盾牌與道路標示：地圖沿線與導航路牌正式支援顯示 E4、E5 等高速公路盾牌徽章。',
          '日夜模式與遊戲時間連動：支援切換日間亮色地圖／夜間暗色導航模式，夜間行駛時具備高對比公路發光邊框，雙螢幕跑圖更護眼。',
        ],
      },
      {
        heading: '2. 智慧導航體驗強化',
        items: [
          '下個步驟剩餘格數：模擬導航期間，頂部路牌即時倒數距離下一個轉彎或出口的剩餘格數，接近路口前自動變色提醒準備變道。',
          '高速公路交流道預告：行駛於 E4、E5 等國道時，畫面將顯示半透明預告牌，提前通知下一個交流道名稱與距離。',
          '左右駕切換警示（RHD / LHD）：路線經過左右駕切換節點（如神宮寺縣道）時，導航頂部跳出「前方靠左 / 靠右行駛切換」警示，並在路線上標註切換點。',
          '自訂途經點：支援在起點與終點之間新增 1～3 個中途停靠站，自動串接多段最佳路徑。',
          '順路設施篩選：路線規劃完成後，可一鍵搜尋距離路線 100 格以內的加油站或商店，點擊即可直接加入為停靠站。',
          '手動座標定位與即時追蹤：支援輸入目前 (X, Z) 座標即時定位與偏離預覽。',
        ],
      },
      {
        heading: '3. 玩家實用與社群工具',
        items: [
          '地標詳細資訊卡（POI 百科）：點擊地圖上的加油站、交易所、傳送廳或景點，可一鍵複製 /tp 指令或座標，並直接設為起終點。',
          '私人地標書籤（本機儲存）：支援將秘密基地或常去地點儲存為私人書籤（保存於瀏覽器 LocalStorage），可直接作為導航起終點。',
          '迷你雷達 HUD 模式：新增極簡懸浮視窗模式，隱藏側邊欄與非必要按鈕，僅保留指北針、所在縣市、下一路口路牌與簡化地圖。',
          '路線分享與路書匯出：起終點與載具偏好自動寫入網址，並支援一鍵複製純文字版行程路書分享給其他玩家。',
        ],
      },
      {
        heading: '4. 製圖與維護工具',
        items: ['內建地圖資料庫匯入與路網連通性支援，協助後續地圖更新與維護。'],
      },
      {
        heading: '5. 地圖更新',
        items: ['修正格魯卡縣部分繪製錯誤問題', '新增南平縣'],
      },
    ],
  },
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
  const { localizeText, t } = useI18n();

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
        className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2
            id="changelog-modal-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            {t('changelog')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label={t('changelog')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[75vh] overflow-y-auto custom-scrollbar divide-y divide-slate-100 dark:divide-slate-800">
          {CHANGELOG_ENTRIES.map((entry, idx) => (
            <section key={entry.version} className={idx === 0 ? 'pb-5' : 'pt-5 pb-5 last:pb-1'}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-mono-num text-sm font-bold text-slate-900 dark:text-slate-100">
                  {entry.version}
                </h3>
                <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                  {entry.date}
                </span>
              </div>

              {entry.sections && entry.sections.length > 0 && (
                <div className="mt-3 space-y-3">
                  {entry.sections.map((sec) => (
                    <div key={sec.heading}>
                      <h4 className="text-xs font-semibold text-blue-700 dark:text-blue-400 mb-1.5">
                        {localizeText(sec.heading)}
                      </h4>
                      <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {sec.items.map((line) => (
                          <li key={line} className="flex items-start gap-2">
                            <span className="text-slate-400 dark:text-slate-500 select-none">•</span>
                            <span>{localizeText(line)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {entry.items && entry.items.length > 0 && (
                <ul className="mt-2.5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {entry.items.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <span className="text-slate-400 dark:text-slate-500 select-none">•</span>
                      <span>{localizeText(line)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
