import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Flag,
  LogIn,
  MessageSquare,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/LanguageContext';
import { AuthUser, fetchAccountRoleGroups, UserRoleGroup } from '../utils/auth';
import {
  CommentCooldownError,
  compressImageToDataUrl,
  deletePlacePhoto,
  deletePlaceReview,
  fetchPlaceCommunity,
  formatCooldownRemaining,
  getActiveCommentCooldownUntil,
  PlacePhotoItem,
  PlaceReviewItem,
  submitContentReport,
  submitPlaceReview,
  uploadPlacePhoto,
} from '../utils/community';
import { RoleGroupBadge } from './RoleGroupBadge';

interface PlaceCommunitySectionProps {
  placeKey: string;
  placeName: string;
  activeTab: 'reviews' | 'photos';
  currentUser: AuthUser | null;
  refreshNonce?: number;
  onRequireLogin: () => void;
}

export const PlaceCommunitySection: React.FC<PlaceCommunitySectionProps> = ({
  placeKey,
  placeName,
  activeTab,
  currentUser,
  refreshNonce = 0,
  onRequireLogin,
}) => {
  const { language, localizeText, t } = useI18n();
  const [reviews, setReviews] = useState<PlaceReviewItem[]>([]);
  const [photos, setPhotos] = useState<PlacePhotoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [reportingTarget, setReportingTarget] = useState<{
    type: 'review' | 'photo';
    id: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const [lightboxPhoto, setLightboxPhoto] = useState<PlacePhotoItem | null>(null);
  const [roleGroupsByLower, setRoleGroupsByLower] = useState<Record<string, UserRoleGroup>>({});
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPlaceCommunity(placeKey);
      setReviews(res.reviews);
      setPhotos(res.photos);
      const authorIds = [
        ...res.reviews.map((r) => r.authorIdLower),
        ...res.photos.map((p) => p.authorIdLower),
      ];
      if (authorIds.length > 0) {
        const groups = await fetchAccountRoleGroups(authorIds);
        setRoleGroupsByLower(groups);
      } else {
        setRoleGroupsByLower({});
      }
    } catch {
      // Keep quiet if transient read fails
    } finally {
      setLoading(false);
    }
  }, [placeKey]);

  useEffect(() => {
    setFeedback(null);
    setReportingTarget(null);
    setReportReason('');
    void loadData();
  }, [loadData, refreshNonce]);

  useEffect(() => {
    let cancelled = false;
    if (!currentUser) {
      setCooldownUntilMs(0);
      return;
    }
    getActiveCommentCooldownUntil(currentUser)
      .then((until) => {
        if (!cancelled) {
          setCooldownUntilMs(until);
          setNowTick(Date.now());
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  const isCoolingDown = cooldownUntilMs > nowTick;

  useEffect(() => {
    if (cooldownUntilMs <= Date.now()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= cooldownUntilMs) {
        setCooldownUntilMs(0);
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntilMs]);

  const avgRating = useMemo(() => {
    if (reviews.length === 0) return null;
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    return (sum / reviews.length).toFixed(1);
  }, [reviews]);

  const isAdmin = currentUser?.role === 'admin';

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    setFeedback(null);
    setSubmittingReview(true);
    try {
      await submitPlaceReview(currentUser, placeKey, placeName, ratingInput, commentInput);
      setCommentInput('');
      setRatingInput(5);
      await loadData();
      setFeedback({ type: 'ok', text: '已送出評分與評論' });
    } catch (err) {
      if (err instanceof CommentCooldownError) {
        setCooldownUntilMs(err.cooldownUntilMs);
        setNowTick(Date.now());
      }
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '評分送出失敗',
      });
    } finally {
      setSubmittingReview(false);
    }
  };

  const handlePhotoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    setFeedback(null);
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      await uploadPlacePhoto(currentUser, placeKey, placeName, photoCaption, compressed);
      setPhotoCaption('');
      await loadData();
      setFeedback({ type: 'ok', text: '照片已公開上傳，所有人皆可瀏覽' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '照片上傳失敗',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingTarget) return;
    setFeedback(null);
    setSubmittingReport(true);
    try {
      await submitContentReport({
        targetType: reportingTarget.type,
        targetId: reportingTarget.id,
        placeKey,
        placeName,
        reason: reportReason,
        reporterMcId: currentUser?.mcId || '匿名玩家',
      });
      setReportingTarget(null);
      setReportReason('');
      setFeedback({ type: 'ok', text: t('reportSent') });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '檢舉送出失敗',
      });
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <div className="space-y-3">
      {activeTab === 'reviews' ? (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
            <span>{t('reviewsHeading')}</span>
          </div>
          {avgRating !== null ? (
            <span className="font-mono-num text-xs font-bold text-amber-600 dark:text-amber-400">
              ★ {avgRating} ({reviews.length})
            </span>
          ) : (
            <span className="text-[11px] text-slate-400">{t('noRatingsYet')}</span>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>{t('photosHeading')}</span>
          </div>
          <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
            {photos.length}
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`px-2.5 py-1.5 rounded-lg text-[11px] border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {localizeText(feedback.text)}
        </div>
      )}

      {/* Rating / Photo Action Form */}
      {currentUser ? (
        activeTab === 'reviews' ? (
          <form
            onSubmit={handleReviewSubmit}
            className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 flex-wrap min-w-0">
                <span>{t('ratingAsPrefix')}</span>
                <strong className="text-slate-700 dark:text-slate-200">{currentUser.mcId}</strong>
                <RoleGroupBadge
                  roleGroup={currentUser.roleGroup}
                  isMapCreator={currentUser.role === 'admin'}
                  compact
                />
                <span>{t('ratingAsSuffix')}</span>
              </span>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRatingInput(star)}
                    className="p-0.5 cursor-pointer"
                    aria-label={`${star} stars`}
                  >
                    <Star
                      className={`w-4 h-4 ${
                        star <= ratingInput
                          ? 'text-amber-500 fill-amber-500'
                          : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            {isCoolingDown && (
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-medium text-amber-800 dark:text-amber-200">
                {t('cooldownNoticePrefix')}
                <span className="font-mono-num font-bold">
                  {formatCooldownRemaining(cooldownUntilMs, language)}
                </span>
                {t('cooldownNoticeSuffix')}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                maxLength={400}
                disabled={isCoolingDown}
                placeholder={t('reviewPlaceholder')}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={submittingReview || isCoolingDown}
                className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shrink-0"
              >
                {submittingReview ? t('submittingBtn') : t('submitRating')}
              </button>
            </div>
          </form>
        ) : (
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoFileSelected}
              className="hidden"
            />
            <input
              type="text"
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
              maxLength={160}
              placeholder={t('photoCaptionPlaceholder')}
              className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              disabled={uploadingPhoto}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>{uploadingPhoto ? t('uploadingPhoto') : t('uploadPhoto')}</span>
            </button>
          </div>
        )
      ) : (
        <button
          type="button"
          onClick={onRequireLogin}
          className="w-full min-h-[38px] px-3 rounded-xl border border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/25 text-blue-700 dark:text-blue-300 text-xs font-medium flex items-center justify-center gap-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
        >
          <LogIn className="w-3.5 h-3.5" />
          <span>{activeTab === 'reviews' ? t('loginToReview') : t('loginToPhoto')}</span>
        </button>
      )}

      {/* Inline Report Form */}
      {reportingTarget && reportingTarget.type === (activeTab === 'photos' ? 'photo' : 'review') && (
        <form
          onSubmit={handleSubmitReport}
          className="p-2.5 rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 space-y-2"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-rose-800 dark:text-rose-200">
            <span>{t('reportBtn')}</span>
            <button
              type="button"
              onClick={() => setReportingTarget(null)}
              className="p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              maxLength={300}
              placeholder={t('reportReasonPlaceholder')}
              className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submittingReport || !reportReason.trim()}
              className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-medium cursor-pointer shrink-0"
            >
              {t('submitReport')}
            </button>
          </div>
        </form>
      )}

      {/* Photos Tab Content */}
      {activeTab === 'photos' && (
        loading ? (
          <div className="text-[11px] text-slate-400 py-2">{t('loadingText')}</div>
        ) : photos.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 max-h-[38dvh] md:max-h-64 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar pr-0.5">
            {photos.map((photo) => (
              <div
                key={photo.id}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(photo)}
                  className="block w-full h-24 bg-slate-100 dark:bg-slate-800 overflow-hidden cursor-pointer"
                >
                  <img
                    src={photo.imageDataUrl}
                    alt={photo.caption || placeName}
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="px-2 py-1.5 flex items-center justify-between gap-1 text-[11px]">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-slate-700 dark:text-slate-200 truncate font-medium">
                      {photo.authorMcId}
                    </span>
                    <RoleGroupBadge
                      roleGroup={roleGroupsByLower[photo.authorIdLower]}
                      compact
                    />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setReportingTarget({ type: 'photo', id: photo.id });
                        setReportReason('');
                      }}
                      title="檢舉此照片"
                      className="px-1.5 py-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      <span>{t('reportBtn')}</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deletePlacePhoto(photo.id);
                          await loadData();
                        }}
                        title={t('adminDeleteBtn')}
                        className="p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                {photo.caption && (
                  <div className="px-2 pb-1.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {photo.caption}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-400 dark:text-slate-500 py-4 text-center">
            {t('noPhotosYet')}
          </div>
        )
      )}

      {/* Reviews Tab Content (Vertically Scrollable) */}
      {activeTab === 'reviews' && (
        loading ? (
          <div className="text-[11px] text-slate-400 py-2">{t('loadingText')}</div>
        ) : reviews.length > 0 ? (
          <div className="space-y-1.5 max-h-[38dvh] md:max-h-64 overflow-y-auto overscroll-contain touch-pan-y custom-scrollbar pr-0.5">
            {reviews.map((rev) => (
              <div
                key={rev.id}
                className="p-2.5 rounded-lg bg-slate-50/75 dark:bg-slate-800/45 border border-slate-100 dark:border-slate-800 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <MessageSquare className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      {rev.authorMcId}
                    </span>
                    <RoleGroupBadge
                      roleGroup={roleGroupsByLower[rev.authorIdLower]}
                      compact
                    />
                    <span className="font-mono-num text-amber-500 text-[11px] shrink-0">
                      {'★'.repeat(rev.rating)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setReportingTarget({ type: 'review', id: rev.id });
                        setReportReason('');
                      }}
                      className="px-1.5 py-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Flag className="w-3 h-3" />
                      <span>{t('reportBtn')}</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deletePlaceReview(rev.id);
                          await loadData();
                        }}
                        title={t('adminDeleteBtn')}
                        className="p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                {rev.comment && (
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                    {rev.comment}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-400 dark:text-slate-500 py-4 text-center">
            {t('noReviewsYet')}
          </div>
        )
      )}

      {/* Photo Lightbox */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {lightboxPhoto.authorMcId}
                {language === 'en' ? '' : ''}
              </span>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-2">
              <img
                src={lightboxPhoto.imageDataUrl}
                alt={lightboxPhoto.caption || placeName}
                className="max-h-[65vh] w-auto object-contain rounded-lg"
              />
            </div>
            {lightboxPhoto.caption && (
              <div className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                {lightboxPhoto.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
