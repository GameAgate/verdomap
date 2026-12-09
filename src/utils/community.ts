import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { BookmarkPlace, MapBuilding, Point2D } from '../types/map';
import {
  AuthUser,
  getAccountCommentCooldownUntil,
  setAccountCommentCooldownUntil,
} from './auth';

export interface PlaceReviewItem {
  id: string;
  placeKey: string;
  placeName: string;
  authorMcId: string;
  authorIdLower: string;
  rating: number;
  comment: string;
  createdAtMs: number;
}

export interface PlacePhotoItem {
  id: string;
  placeKey: string;
  placeName: string;
  authorMcId: string;
  authorIdLower: string;
  caption: string;
  imageDataUrl: string;
  createdAtMs: number;
}

export interface PlaceNoteItem {
  id: string;
  placeKey: string;
  placeName: string;
  authorMcId: string;
  note: string;
  createdAtMs: number;
}

export interface ContentReportItem {
  id: string;
  targetType: 'review' | 'photo' | 'note';
  targetId: string;
  placeKey: string;
  placeName: string;
  reason: string;
  reporterMcId: string;
  status: 'open' | 'resolved';
  createdAtMs: number;
}

export function getPlaceKey(
  selectedBuilding: MapBuilding | null,
  selectedCoord: Point2D | null,
  selectedBookmark: BookmarkPlace | null
): string {
  if (selectedBuilding) {
    const cleaned = selectedBuilding.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    if (cleaned.length >= 1) {
      return `b_${cleaned}`;
    }
    return `c_${Math.round(selectedBuilding.x)}_${Math.round(selectedBuilding.z)}`;
  }
  const pt = selectedBookmark ?? selectedCoord;
  if (pt) {
    return `c_${Math.round(pt.x)}_${Math.round(pt.z)}`;
  }
  return 'c_0_0';
}

function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function extractTimestampMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return 0;
}

export async function compressImageToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('僅支援上傳圖片檔案（JPG、PNG、WebP）');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('原始圖片過大，請選擇 15MB 以內的圖片');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('圖片讀取失敗'));
      el.src = objectUrl;
    });

    const encodeAt = (maxDim: number, quality: number): string => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('瀏覽器不支援圖片壓縮處理');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    };

    const attempts: [number, number][] = [
      [720, 0.72],
      [560, 0.56],
      [440, 0.45],
    ];

    for (const [dim, q] of attempts) {
      const out = encodeAt(dim, q);
      if (out.length <= 420000) {
        return out;
      }
    }
    throw new Error('圖片壓縮後仍超過限制，請改選解析度較低的圖片');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function fetchPlaceCommunity(placeKey: string): Promise<{
  reviews: PlaceReviewItem[];
  photos: PlacePhotoItem[];
}> {
  const safeKey = placeKey.slice(0, 128);
  let reviewsSnap;
  let photosSnap;
  try {
    [reviewsSnap, photosSnap] = await Promise.all([
      getDocs(query(collection(db, 'place_reviews'), where('placeKey', '==', safeKey), limit(100))),
      getDocs(query(collection(db, 'place_photos'), where('placeKey', '==', safeKey), limit(100))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `place_community/${safeKey}`);
  }

  const reviews: PlaceReviewItem[] = [];
  reviewsSnap.forEach((docSnap) => {
    const d = docSnap.data();
    reviews.push({
      id: docSnap.id,
      placeKey: String(d.placeKey ?? safeKey),
      placeName: String(d.placeName ?? ''),
      authorMcId: String(d.authorMcId ?? ''),
      authorIdLower: String(d.authorIdLower ?? ''),
      rating: typeof d.rating === 'number' ? d.rating : 5,
      comment: String(d.comment ?? ''),
      createdAtMs: extractTimestampMs(d.createdAt),
    });
  });
  reviews.sort((a, b) => b.createdAtMs - a.createdAtMs);

  const photos: PlacePhotoItem[] = [];
  photosSnap.forEach((docSnap) => {
    const d = docSnap.data();
    photos.push({
      id: docSnap.id,
      placeKey: String(d.placeKey ?? safeKey),
      placeName: String(d.placeName ?? ''),
      authorMcId: String(d.authorMcId ?? ''),
      authorIdLower: String(d.authorIdLower ?? ''),
      caption: String(d.caption ?? ''),
      imageDataUrl: String(d.imageDataUrl ?? ''),
      createdAtMs: extractTimestampMs(d.createdAt),
    });
  });
  photos.sort((a, b) => b.createdAtMs - a.createdAtMs);

  return { reviews, photos };
}

export const COMMENT_SPAM_WINDOW_MS = 3 * 60 * 1000;
export const COMMENT_SPAM_MAX_IN_WINDOW = 7;
export const COMMENT_SPAM_COOLDOWN_MS = 2 * 60 * 1000;

const COOLDOWN_STORAGE_KEY = 'verdomap_comment_cooldown_v1';
const RECENT_REVIEW_TS_KEY = 'verdomap_recent_review_ts_v1';

export class CommentCooldownError extends Error {
  cooldownUntilMs: number;
  constructor(cooldownUntilMs: number, message: string) {
    super(message);
    this.name = 'CommentCooldownError';
    this.cooldownUntilMs = cooldownUntilMs;
  }
}

export function formatCooldownRemaining(untilMs: number, language = 'zh-TW'): string {
  const sec = Math.max(1, Math.ceil((untilMs - Date.now()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (language === 'en') {
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
}

function readLocalCooldownMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(COOLDOWN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalCooldownUntil(mcIdLower: string, untilMs: number): void {
  try {
    const map = readLocalCooldownMap();
    map[mcIdLower] = untilMs;
    window.localStorage.setItem(COOLDOWN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function readLocalRecentReviewTimestamps(mcIdLower: string, nowMs: number): number[] {
  try {
    const raw = window.localStorage.getItem(RECENT_REVIEW_TS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const arr = parsed[mcIdLower];
    if (!Array.isArray(arr)) return [];
    const cutoff = nowMs - COMMENT_SPAM_WINDOW_MS;
    return arr.filter((t): t is number => typeof t === 'number' && t >= cutoff && t <= nowMs + 5000);
  } catch {
    return [];
  }
}

function appendLocalRecentReviewTimestamp(mcIdLower: string, nowMs: number): void {
  try {
    const raw = window.localStorage.getItem(RECENT_REVIEW_TS_KEY);
    const parsed = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
    const cutoff = nowMs - COMMENT_SPAM_WINDOW_MS;
    const prev = Array.isArray(parsed[mcIdLower])
      ? (parsed[mcIdLower] as unknown[]).filter(
          (t): t is number => typeof t === 'number' && t >= cutoff && t <= nowMs + 5000
        )
      : [];
    prev.push(nowMs);
    parsed[mcIdLower] = prev.slice(-20);
    window.localStorage.setItem(RECENT_REVIEW_TS_KEY, JSON.stringify(parsed));
  } catch {
    // ignore
  }
}

export async function getActiveCommentCooldownUntil(user: AuthUser): Promise<number> {
  const localMap = readLocalCooldownMap();
  const localUntil = localMap[user.mcIdLower] ?? 0;
  const remoteUntil =
    user.role === 'user' ? await getAccountCommentCooldownUntil(user.mcIdLower) : 0;
  const maxUntil = Math.max(localUntil, remoteUntil);
  if (maxUntil > Date.now()) {
    if (maxUntil > localUntil) {
      writeLocalCooldownUntil(user.mcIdLower, maxUntil);
    }
    return maxUntil;
  }
  return 0;
}

export async function fetchAllPlaceReviews(): Promise<PlaceReviewItem[]> {
  try {
    const q = query(
      collection(db, 'place_reviews'),
      where('rating', 'in', [1, 2, 3, 4, 5]),
      limit(250)
    );
    const snap = await getDocs(q);
    const reviews: PlaceReviewItem[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      reviews.push({
        id: docSnap.id,
        placeKey: String(d.placeKey ?? ''),
        placeName: String(d.placeName ?? ''),
        authorMcId: String(d.authorMcId ?? ''),
        authorIdLower: String(d.authorIdLower ?? ''),
        rating: typeof d.rating === 'number' ? d.rating : 5,
        comment: String(d.comment ?? ''),
        createdAtMs: extractTimestampMs(d.createdAt),
      });
    });
    reviews.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return reviews;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'place_reviews');
  }
}

export async function submitPlaceReview(
  user: AuthUser,
  placeKey: string,
  placeName: string,
  rating: number,
  comment: string
): Promise<void> {
  const nowMs = Date.now();
  const activeCooldown = await getActiveCommentCooldownUntil(user);
  if (activeCooldown > nowMs) {
    throw new CommentCooldownError(
      activeCooldown,
      `偵測到短時間內濫發訊息，您目前處於冷卻中，請於 ${formatCooldownRemaining(activeCooldown)} 後再留言`
    );
  }

  let firestoreRecentCount = 0;
  try {
    const recentSnap = await getDocs(
      query(
        collection(db, 'place_reviews'),
        where('authorIdLower', '==', user.mcIdLower),
        limit(40)
      )
    );
    const cutoff = nowMs - COMMENT_SPAM_WINDOW_MS;
    recentSnap.forEach((docSnap) => {
      const ms = extractTimestampMs(docSnap.data().createdAt);
      if (ms >= cutoff) {
        firestoreRecentCount += 1;
      }
    });
  } catch {
    // Fall back to local timestamp window if query fails transiently
  }

  const localRecentCount = readLocalRecentReviewTimestamps(user.mcIdLower, nowMs).length;
  const effectiveCount = Math.max(firestoreRecentCount, localRecentCount);

  if (effectiveCount >= COMMENT_SPAM_MAX_IN_WINDOW) {
    const untilMs = nowMs + COMMENT_SPAM_COOLDOWN_MS;
    writeLocalCooldownUntil(user.mcIdLower, untilMs);
    if (user.role === 'user') {
      await setAccountCommentCooldownUntil(user.mcIdLower, untilMs);
    }
    throw new CommentCooldownError(
      untilMs,
      `偵測到您在 3 分鐘內留言超過 ${COMMENT_SPAM_MAX_IN_WINDOW} 次（濫發訊息），已冷卻 2 分鐘`
    );
  }

  const safeRating = Math.max(1, Math.min(5, Math.round(rating)));
  const cleanComment = comment.trim().slice(0, 400);
  const reviewId = generateDocId('rev');
  try {
    await setDoc(doc(db, 'place_reviews', reviewId), {
      placeKey: placeKey.slice(0, 128),
      placeName: placeName.trim().slice(0, 120) || '未命名地點',
      authorMcId: user.mcId.slice(0, 32),
      authorIdLower: user.mcIdLower.slice(0, 48),
      rating: safeRating,
      comment: cleanComment,
      createdAt: serverTimestamp(),
    });
    appendLocalRecentReviewTimestamp(user.mcIdLower, Date.now());
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `place_reviews/${reviewId}`);
  }
}

export async function deletePlaceReview(reviewId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'place_reviews', reviewId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `place_reviews/${reviewId}`);
  }
}

export async function uploadPlacePhoto(
  user: AuthUser,
  placeKey: string,
  placeName: string,
  caption: string,
  imageDataUrl: string
): Promise<void> {
  const photoId = generateDocId('pho');
  try {
    await setDoc(doc(db, 'place_photos', photoId), {
      placeKey: placeKey.slice(0, 128),
      placeName: placeName.trim().slice(0, 120) || '未命名地點',
      authorMcId: user.mcId.slice(0, 32),
      authorIdLower: user.mcIdLower.slice(0, 48),
      caption: caption.trim().slice(0, 160),
      imageDataUrl,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `place_photos/${photoId}`);
  }
}

export async function deletePlacePhoto(photoId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'place_photos', photoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `place_photos/${photoId}`);
  }
}

export async function fetchPlaceNotes(placeKey: string): Promise<PlaceNoteItem[]> {
  const safeKey = placeKey.slice(0, 128);
  let directSnap;
  let listSnap;
  try {
    [directSnap, listSnap] = await Promise.all([
      getDoc(doc(db, 'place_notes', safeKey)),
      getDocs(query(collection(db, 'place_notes'), where('placeKey', '==', safeKey), limit(20))),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `place_notes/${safeKey}`);
  }

  const byId = new Map<string, PlaceNoteItem>();
  const pushDoc = (docSnap: { id: string; data: () => Record<string, unknown> }) => {
    const d = docSnap.data();
    byId.set(docSnap.id, {
      id: docSnap.id,
      placeKey: String(d.placeKey ?? safeKey),
      placeName: String(d.placeName ?? ''),
      authorMcId: String(d.authorMcId ?? ''),
      note: String(d.note ?? ''),
      createdAtMs: extractTimestampMs(d.createdAt),
    });
  };

  if (directSnap.exists()) {
    pushDoc(directSnap);
  }
  listSnap.forEach((docSnap) => {
    if (!byId.has(docSnap.id)) {
      pushDoc(docSnap);
    }
  });

  const notes = Array.from(byId.values());
  // Enforce strictly 1 note per location (canonical safeKey doc or earliest author wins)
  notes.sort((a, b) => {
    if (a.id === safeKey && b.id !== safeKey) return -1;
    if (b.id === safeKey && a.id !== safeKey) return 1;
    return a.createdAtMs - b.createdAtMs;
  });
  return notes.slice(0, 1);
}

export async function submitPlaceNote(params: {
  placeKey: string;
  placeName: string;
  authorMcId: string;
  note: string;
}): Promise<void> {
  const safeKey = params.placeKey.slice(0, 128);
  const cleanAuthor = params.authorMcId.trim().slice(0, 32);
  if (cleanAuthor.length < 2) {
    throw new Error('請填寫至少 2 個字元的作者名稱或 MC ID');
  }
  const cleanNote = params.note.trim().slice(0, 300);
  if (!cleanNote) {
    throw new Error('請輸入地點說明內容');
  }

  const alreadyExistsMsg = '此地點已有說明（每個地點僅限一人撰寫一則說明）';
  try {
    const [directSnap, listSnap] = await Promise.all([
      getDoc(doc(db, 'place_notes', safeKey)),
      getDocs(query(collection(db, 'place_notes'), where('placeKey', '==', safeKey), limit(1))),
    ]);
    if (directSnap.exists() || !listSnap.empty) {
      throw new Error(alreadyExistsMsg);
    }
  } catch (err) {
    if (err instanceof Error && err.message === alreadyExistsMsg) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, `place_notes/${safeKey}`);
  }

  try {
    await setDoc(doc(db, 'place_notes', safeKey), {
      placeKey: safeKey,
      placeName: params.placeName.trim().slice(0, 120) || '未命名地點',
      authorMcId: cleanAuthor,
      note: cleanNote,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    try {
      const checkSnap = await getDoc(doc(db, 'place_notes', safeKey));
      if (checkSnap.exists()) {
        throw new Error(alreadyExistsMsg);
      }
    } catch (innerErr) {
      if (innerErr instanceof Error && innerErr.message === alreadyExistsMsg) {
        throw innerErr;
      }
    }
    handleFirestoreError(err, OperationType.CREATE, `place_notes/${safeKey}`);
  }
}

export async function deletePlaceNote(noteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'place_notes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `place_notes/${noteId}`);
  }
}

export async function submitContentReport(params: {
  targetType: 'review' | 'photo' | 'note';
  targetId: string;
  placeKey: string;
  placeName: string;
  reason: string;
  reporterMcId: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 300);
  if (!cleanReason) throw new Error('請輸入檢舉原因');
  const reportId = generateDocId('rep');
  try {
    await setDoc(doc(db, 'content_reports', reportId), {
      targetType: params.targetType,
      targetId: params.targetId,
      placeKey: params.placeKey.slice(0, 128),
      placeName: params.placeName.trim().slice(0, 120) || '未命名地點',
      reason: cleanReason,
      reporterMcId: params.reporterMcId.trim().slice(0, 32) || '訪客玩家',
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `content_reports/${reportId}`);
  }
}

export async function fetchContentReports(): Promise<ContentReportItem[]> {
  try {
    const q = query(
      collection(db, 'content_reports'),
      where('targetType', 'in', ['review', 'photo', 'note']),
      limit(150)
    );
    const snap = await getDocs(q);
    const list: ContentReportItem[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const targetType: 'review' | 'photo' | 'note' =
        d.targetType === 'photo' ? 'photo' : d.targetType === 'note' ? 'note' : 'review';
      list.push({
        id: docSnap.id,
        targetType,
        targetId: String(d.targetId ?? ''),
        placeKey: String(d.placeKey ?? ''),
        placeName: String(d.placeName ?? ''),
        reason: String(d.reason ?? ''),
        reporterMcId: String(d.reporterMcId ?? ''),
        status: d.status === 'resolved' ? 'resolved' : 'open',
        createdAtMs: extractTimestampMs(d.createdAt),
      });
    });
    list.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return b.createdAtMs - a.createdAtMs;
    });
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'content_reports');
  }
}

export async function resolveContentReport(reportId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'content_reports', reportId), {
      status: 'resolved',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `content_reports/${reportId}`);
  }
}

export async function fetchTargetPreviewForReport(
  targetType: 'review' | 'photo' | 'note',
  targetId: string
): Promise<{ exists: boolean; text?: string; authorMcId?: string; imageDataUrl?: string }> {
  const col =
    targetType === 'photo'
      ? 'place_photos'
      : targetType === 'note'
      ? 'place_notes'
      : 'place_reviews';
  try {
    const snap = await getDoc(doc(db, col, targetId));
    if (!snap.exists()) return { exists: false };
    const d = snap.data();
    return {
      exists: true,
      authorMcId: String(d.authorMcId ?? ''),
      text:
        targetType === 'photo'
          ? String(d.caption ?? '')
          : targetType === 'note'
          ? String(d.note ?? '')
          : `${d.rating ?? 5}★ ${String(d.comment ?? '')}`,
      imageDataUrl: targetType === 'photo' ? String(d.imageDataUrl ?? '') : undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${col}/${targetId}`);
  }
}
