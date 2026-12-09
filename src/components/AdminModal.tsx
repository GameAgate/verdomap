import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Flag,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';
import {
  AccountDirectoryItem,
  adminCreateAccount,
  adminDeleteAccount,
  adminUpdateAccountRoleGroup,
  fetchAccountRoleGroups,
  listRegisteredAccounts,
  USER_ROLE_GROUP_OPTIONS,
  UserRoleGroup,
} from '../utils/auth';
import {
  ContentReportItem,
  deletePlaceNote,
  deletePlacePhoto,
  deletePlaceReview,
  fetchAllPlaceReviews,
  fetchContentReports,
  fetchTargetPreviewForReport,
  PlaceReviewItem,
  resolveContentReport,
} from '../utils/community';
import { RoleGroupBadge } from './RoleGroupBadge';

interface AdminModalProps {
  open: boolean;
  onClose: () => void;
  onCommunityChanged?: () => void;
}

interface ReportWithPreview extends ContentReportItem {
  preview?: {
    exists: boolean;
    text?: string;
    authorMcId?: string;
    imageDataUrl?: string;
  };
}

export const AdminModal: React.FC<AdminModalProps> = ({
  open,
  onClose,
  onCommunityChanged,
}) => {
  const { language, localizeText, t } = useI18n();
  const [tab, setTab] = useState<'accounts' | 'comments' | 'reports'>('accounts');
  const [accounts, setAccounts] = useState<AccountDirectoryItem[]>([]);
  const [comments, setComments] = useState<PlaceReviewItem[]>([]);
  const [commentSearch, setCommentSearch] = useState('');
  const [roleGroupsByLower, setRoleGroupsByLower] = useState<Record<string, UserRoleGroup>>({});
  const [reports, setReports] = useState<ReportWithPreview[]>([]);
  const [loading, setLoading] = useState(false);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newMcId, setNewMcId] = useState('');
  const [newPin, setNewPin] = useState('');
  const [creating, setCreating] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await listRegisteredAccounts();
      setAccounts(list);
      const map: Record<string, UserRoleGroup> = {};
      for (const item of list) {
        map[item.mcIdLower] = item.roleGroup;
      }
      setRoleGroupsByLower((prev) => ({ ...prev, ...map }));
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '無法讀取帳號清單',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadComments = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchAllPlaceReviews();
      setComments(list);
      const authorIds = list.map((c) => c.authorIdLower).filter(Boolean);
      if (authorIds.length > 0) {
        const groups = await fetchAccountRoleGroups(authorIds);
        setRoleGroupsByLower((prev) => ({ ...prev, ...groups }));
      }
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '無法讀取留言紀錄',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchContentReports();
      const enriched = await Promise.all(
        list.map(async (rep) => {
          try {
            const preview = await fetchTargetPreviewForReport(rep.targetType, rep.targetId);
            return { ...rep, preview };
          } catch {
            return rep;
          }
        })
      );
      setReports(enriched);
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '無法讀取檢舉項目',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    if (tab === 'accounts') {
      void loadAccounts();
    } else if (tab === 'comments') {
      void loadComments();
    } else {
      void loadReports();
    }
  }, [loadAccounts, loadComments, loadReports, open, tab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const filteredComments = useMemo(() => {
    const q = commentSearch.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter(
      (c) =>
        c.authorMcId.toLowerCase().includes(q) ||
        c.placeName.toLowerCase().includes(q) ||
        c.comment.toLowerCase().includes(q)
    );
  }, [commentSearch, comments]);

  if (!open) return null;

  const getRoleGroupOptionLabel = (val: UserRoleGroup): string => {
    if (!val) return t('roleGroupNone');
    const found = USER_ROLE_GROUP_OPTIONS.find((opt) => opt.value === val);
    if (!found) return t('roleGroupNone');
    if (language === 'en') return found.labelEn;
    return localizeText(found.labelZh);
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    setCreating(true);
    try {
      const item = await adminCreateAccount(newMcId, newPin);
      setAccounts((prev) => [item, ...prev]);
      setNewMcId('');
      setNewPin('');
      setStatusMsg({ type: 'ok', text: `已新增帳號「${item.mcId}」` });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '新增帳號失敗',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRoleGroupChange = async (item: AccountDirectoryItem, nextGroup: UserRoleGroup) => {
    setStatusMsg(null);
    setUpdatingRoleId(item.mcIdLower);
    try {
      await adminUpdateAccountRoleGroup(item.mcIdLower, nextGroup);
      setAccounts((prev) =>
        prev.map((a) => (a.mcIdLower === item.mcIdLower ? { ...a, roleGroup: nextGroup } : a))
      );
      setRoleGroupsByLower((prev) => ({ ...prev, [item.mcIdLower]: nextGroup }));
      onCommunityChanged?.();
      const label = getRoleGroupOptionLabel(nextGroup);
      setStatusMsg({
        type: 'ok',
        text:
          language === 'en'
            ? `Updated "${item.mcId}" role group to "${label}"`
            : localizeText(`已將「${item.mcId}」的身份組設為「${label}」`),
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '更新身份組失敗',
      });
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleDeleteAccount = async (item: AccountDirectoryItem) => {
    setStatusMsg(null);
    try {
      await adminDeleteAccount(item.mcIdLower);
      setAccounts((prev) => prev.filter((a) => a.mcIdLower !== item.mcIdLower));
      setStatusMsg({ type: 'ok', text: `已刪除帳號「${item.mcId}」` });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '刪除帳號失敗',
      });
    }
  };

  const handleDeleteComment = async (rev: PlaceReviewItem) => {
    setStatusMsg(null);
    try {
      await deletePlaceReview(rev.id);
      setComments((prev) => prev.filter((c) => c.id !== rev.id));
      onCommunityChanged?.();
      setStatusMsg({
        type: 'ok',
        text:
          language === 'en'
            ? `Deleted comment by "${rev.authorMcId}"`
            : localizeText(`已刪除「${rev.authorMcId}」在「${rev.placeName}」的留言`),
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '刪除留言失敗',
      });
    }
  };

  const handleDeleteReportedTarget = async (rep: ReportWithPreview) => {
    setStatusMsg(null);
    try {
      if (rep.targetType === 'photo') {
        await deletePlacePhoto(rep.targetId);
      } else if (rep.targetType === 'note') {
        await deletePlaceNote(rep.targetId);
      } else {
        await deletePlaceReview(rep.targetId);
      }
      if (rep.status === 'open') {
        await resolveContentReport(rep.id);
      }
      setReports((prev) =>
        prev.map((r) =>
          r.id === rep.id
            ? { ...r, status: 'resolved', preview: { exists: false } }
            : r
        )
      );
      onCommunityChanged?.();
      setStatusMsg({ type: 'ok', text: '已刪除違規內容並標記為已處理' });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '刪除失敗',
      });
    }
  };

  const handleResolveOnly = async (rep: ReportWithPreview) => {
    setStatusMsg(null);
    try {
      await resolveContentReport(rep.id);
      setReports((prev) =>
        prev.map((r) => (r.id === rep.id ? { ...r, status: 'resolved' } : r))
      );
      setStatusMsg({ type: 'ok', text: '已標記檢舉為已處理' });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '更新失敗',
      });
    }
  };

  const localeStr = language === 'en' ? 'en-US' : language === 'zh-CN' ? 'zh-CN' : 'zh-TW';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            <h2
              id="admin-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {t('adminPanel')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={t('adminPanel')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[80vh] overflow-y-auto custom-scrollbar space-y-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('accounts')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-2 ${
                tab === 'accounts'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>{t('adminTabAccounts')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('comments')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-2 ${
                tab === 'comments'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{t('adminTabComments')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('reports')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap px-2 ${
                tab === 'reports'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Flag className="w-3.5 h-3.5 shrink-0" />
              <span>{t('adminTabReports')}</span>
            </button>
          </div>

          {statusMsg && (
            <div
              className={`px-3 py-2 rounded-lg text-xs border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {tab === 'accounts' ? (
            <div className="space-y-4">
              <form
                onSubmit={handleAddAccount}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <UserPlus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>{t('adminAddAccountTitle')}</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newMcId}
                    onChange={(e) => setNewMcId(e.target.value)}
                    placeholder="MC ID"
                    className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={3}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 3))}
                    placeholder={t('authPinPlaceholder')}
                    className="w-full sm:w-28 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={creating}
                    className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    {creating ? t('submittingBtn') : t('adminCreateBtn')}
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {loading ? (
                  <div className="p-5 text-center text-xs text-slate-500">{t('loadingText')}</div>
                ) : accounts.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    {language === 'en' ? 'No registered player accounts' : localizeText('尚無已註冊的玩家帳號')}
                  </div>
                ) : (
                  accounts.map((acc) => (
                    <div
                      key={acc.mcIdLower}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {acc.mcId}
                          </span>
                          <RoleGroupBadge roleGroup={acc.roleGroup} compact />
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {acc.createdAtMs
                            ? new Date(acc.createdAtMs).toLocaleDateString(localeStr)
                            : language === 'en'
                            ? 'Just now'
                            : localizeText('剛剛')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`${t('roleGroupLabel')} - ${acc.mcId}`}
                          value={acc.roleGroup}
                          disabled={updatingRoleId === acc.mcIdLower}
                          onChange={(e) =>
                            void handleRoleGroupChange(acc, e.target.value as UserRoleGroup)
                          }
                          className="h-[34px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 disabled:opacity-50 cursor-pointer"
                        >
                          <option value="">{t('roleGroupNone')}</option>
                          {USER_ROLE_GROUP_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {language === 'en' ? opt.labelEn : localizeText(opt.labelZh)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAccount(acc)}
                          className="min-h-[34px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('adminDeleteBtn')}</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : tab === 'comments' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={commentSearch}
                    onChange={(e) => setCommentSearch(e.target.value)}
                    placeholder={t('commentLogSearchPlaceholder')}
                    className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadComments()}
                  disabled={loading}
                  title={t('refreshBtn')}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>{t('refreshBtn')}</span>
                </button>
              </div>

              {loading ? (
                <div className="p-5 text-center text-xs text-slate-500">{t('loadingText')}</div>
              ) : filteredComments.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500 border border-slate-200 dark:border-slate-800 rounded-xl">
                  {t('commentLogEmpty')}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredComments.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap text-xs">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {rev.authorMcId}
                            </span>
                            <RoleGroupBadge
                              roleGroup={roleGroupsByLower[rev.authorIdLower]}
                              compact
                            />
                            <span className="font-mono-num text-amber-500 text-[11px]">
                              {'★'.repeat(rev.rating)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-blue-700 dark:text-blue-400 font-medium">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{localizeText(rev.placeName)}</span>
                            <span className="text-slate-400 dark:text-slate-500 font-normal">
                              ·{' '}
                              {rev.createdAtMs
                                ? new Date(rev.createdAtMs).toLocaleString(localeStr, {
                                    month: '2-digit',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : ''}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteComment(rev)}
                          title={t('adminDeleteBtn')}
                          className="min-h-[30px] px-2 rounded-lg border border-rose-200 dark:border-rose-900/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{t('adminDeleteBtn')}</span>
                        </button>
                      </div>

                      {rev.comment ? (
                        <div className="text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 rounded-lg px-2.5 py-1.5 border border-slate-200/80 dark:border-slate-700/80 break-words">
                          {rev.comment}
                        </div>
                      ) : (
                        <div className="text-[11px] italic text-slate-400 dark:text-slate-500">
                          {t('commentLogNoText')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {loading ? (
                <div className="p-5 text-center text-xs text-slate-500">{t('loadingText')}</div>
              ) : reports.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">
                  {language === 'en' ? 'No moderation reports' : localizeText('目前沒有任何檢舉案件')}
                </div>
              ) : (
                reports.map((rep) => {
                  const targetLabel =
                    rep.targetType === 'photo'
                      ? language === 'en'
                        ? 'Photo'
                        : localizeText('照片')
                      : rep.targetType === 'note'
                      ? language === 'en'
                        ? 'Note'
                        : localizeText('說明')
                      : language === 'en'
                      ? 'Review'
                      : localizeText('評論');
                  return (
                    <div
                      key={rep.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                          {rep.targetType === 'photo' ? (
                            <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                          ) : (
                            <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
                          )}
                          {targetLabel} · {rep.placeName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            rep.status === 'open'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                          }`}
                        >
                          {rep.status === 'open' ? t('adminStatusPending') : t('adminStatusResolved')}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 dark:text-slate-300">
                        {rep.reason} ({rep.reporterMcId})
                      </div>

                      {rep.preview?.exists ? (
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
                          <div className="text-slate-500 dark:text-slate-400">
                            {rep.preview.authorMcId}
                          </div>
                          {rep.preview.text && (
                            <div className="text-slate-800 dark:text-slate-200 break-words">
                              {rep.preview.text}
                            </div>
                          )}
                          {rep.preview.imageDataUrl && (
                            <img
                              src={rep.preview.imageDataUrl}
                              alt="Reported attachment"
                              className="w-full max-h-40 object-contain rounded-lg bg-slate-100 dark:bg-slate-800"
                            />
                          )}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">{t('adminTargetRemoved')}</div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        {rep.preview?.exists && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteReportedTarget(rep)}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>
                              {t('adminDeleteBtn')} {targetLabel}
                            </span>
                          </button>
                        )}
                        {rep.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => void handleResolveOnly(rep)}
                            className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{t('adminMarkResolved')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
