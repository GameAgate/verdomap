import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export interface AuthUser {
  mcId: string;
  mcIdLower: string;
  role: 'user' | 'admin';
}

export interface AccountDirectoryItem {
  mcId: string;
  mcIdLower: string;
  role: 'user';
  createdAtMs: number;
}

const SESSION_STORAGE_KEY = 'verdomap_session_v1';
const ADMIN_ID_DIGEST =
  '8d01e610a5aad46ce042358c040be5a1a99bb0e465de1654df3557ed9b3485d5';
const ADMIN_CRED_DIGEST =
  'e795c527a620c967c6c02f222fb5ce41f98130209f7c1e15e1769cf6f951b1aa';

const MC_ID_REGEX = /^[a-zA-Z0-9_-]{2,24}$/;
const PIN_REGEX = /^\d{3}$/;

export function validateMcId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '請輸入 Minecraft ID';
  if (!MC_ID_REGEX.test(trimmed)) {
    return 'MC ID 需為 2 至 24 字元的英文字母、數字、底線 (_) 或連字號 (-)';
  }
  return null;
}

export function validateThreeDigitPin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!PIN_REGEX.test(trimmed)) {
    return '密碼必須為 3 位數字（例如 012）';
  }
  return null;
}

async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function generateSaltHex(byteLength = 12): string {
  const arr = new Uint8Array(byteLength);
  crypto.getRandomValues(arr);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function loadSavedSession(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUser>;
    if (
      parsed &&
      typeof parsed.mcId === 'string' &&
      typeof parsed.mcIdLower === 'string' &&
      (parsed.role === 'user' || parsed.role === 'admin') &&
      MC_ID_REGEX.test(parsed.mcId)
    ) {
      return {
        mcId: parsed.mcId,
        mcIdLower: parsed.mcIdLower,
        role: parsed.role,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSession(user: AuthUser): void {
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSession(): void {
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors
  }
}

async function isReservedIdentifier(mcIdLower: string): Promise<boolean> {
  const idDigest = await sha256Hex(`verdomap-id-check:${mcIdLower}`);
  return idDigest === ADMIN_ID_DIGEST;
}

async function createUserAccountInternal(mcId: string, pin: string): Promise<AuthUser> {
  const trimmedId = mcId.trim();
  const lower = trimmedId.toLowerCase();
  const trimmedPin = pin.trim();

  const idErr = validateMcId(trimmedId);
  if (idErr) throw new Error(idErr);
  const pinErr = validateThreeDigitPin(trimmedPin);
  if (pinErr) throw new Error(pinErr);

  if (await isReservedIdentifier(lower)) {
    throw new Error('此 MC ID 已被註冊');
  }

  const accountRef = doc(db, 'accounts', lower);
  const secretRef = doc(db, 'account_secrets', lower);

  let existingAccount;
  try {
    existingAccount = await getDoc(accountRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `accounts/${lower}`);
  }

  if (existingAccount.exists()) {
    throw new Error('此 MC ID 已被註冊，請改用登入');
  }

  const salt = generateSaltHex(12);
  const pinHash = await sha256Hex(`${salt}:${lower}:${trimmedPin}`);

  try {
    const batch = writeBatch(db);
    batch.set(accountRef, {
      mcId: trimmedId,
      mcIdLower: lower,
      role: 'user',
      createdAt: serverTimestamp(),
    });
    batch.set(secretRef, {
      mcIdLower: lower,
      pinSalt: salt,
      pinHash,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `accounts/${lower}`);
  }

  return {
    mcId: trimmedId,
    mcIdLower: lower,
    role: 'user',
  };
}

export async function registerMcAccount(mcId: string, pin: string): Promise<AuthUser> {
  const user = await createUserAccountInternal(mcId, pin);
  saveSession(user);
  return user;
}

export async function loginMcAccount(mcId: string, pin: string): Promise<AuthUser> {
  const trimmedId = mcId.trim();
  const lower = trimmedId.toLowerCase();
  const trimmedPin = pin.trim();

  const idErr = validateMcId(trimmedId);
  if (idErr) throw new Error(idErr);
  const pinErr = validateThreeDigitPin(trimmedPin);
  if (pinErr) throw new Error(pinErr);

  const credDigest = await sha256Hex(`verdomap-admin-check:${lower}:${trimmedPin}`);
  if (credDigest === ADMIN_CRED_DIGEST) {
    const adminUser: AuthUser = {
      mcId: trimmedId,
      mcIdLower: lower,
      role: 'admin',
    };
    saveSession(adminUser);
    return adminUser;
  }

  if (await isReservedIdentifier(lower)) {
    throw new Error('MC ID 或密碼不正確');
  }

  const accountRef = doc(db, 'accounts', lower);
  const secretRef = doc(db, 'account_secrets', lower);

  let accountSnap;
  let secretSnap;
  try {
    [accountSnap, secretSnap] = await Promise.all([getDoc(accountRef), getDoc(secretRef)]);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `accounts/${lower}`);
  }

  if (!accountSnap.exists() || !secretSnap.exists()) {
    throw new Error('找不到此 MC ID 帳號，請先註冊');
  }

  const accountData = accountSnap.data();
  const secretData = secretSnap.data();
  const pinSalt = typeof secretData.pinSalt === 'string' ? secretData.pinSalt : '';
  const storedHash = typeof secretData.pinHash === 'string' ? secretData.pinHash : '';

  const candidateHash = await sha256Hex(`${pinSalt}:${lower}:${trimmedPin}`);
  if (!pinSalt || candidateHash !== storedHash) {
    throw new Error('MC ID 或 3 位數密碼錯誤');
  }

  const user: AuthUser = {
    mcId: typeof accountData.mcId === 'string' ? accountData.mcId : trimmedId,
    mcIdLower: lower,
    role: 'user',
  };
  saveSession(user);
  return user;
}

export async function listRegisteredAccounts(): Promise<AccountDirectoryItem[]> {
  try {
    const q = query(collection(db, 'accounts'), where('role', '==', 'user'), limit(200));
    const snap = await getDocs(q);
    const list: AccountDirectoryItem[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const ts = d.createdAt;
      const createdAtMs =
        ts instanceof Timestamp ? ts.toMillis() : typeof ts === 'number' ? ts : 0;
      if (typeof d.mcId === 'string' && typeof d.mcIdLower === 'string') {
        list.push({
          mcId: d.mcId,
          mcIdLower: d.mcIdLower,
          role: 'user',
          createdAtMs,
        });
      }
    });
    list.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'accounts');
  }
}

export async function adminCreateAccount(mcId: string, pin: string): Promise<AccountDirectoryItem> {
  const created = await createUserAccountInternal(mcId, pin);
  return {
    mcId: created.mcId,
    mcIdLower: created.mcIdLower,
    role: 'user',
    createdAtMs: Date.now(),
  };
}

export async function adminDeleteAccount(mcIdLower: string): Promise<void> {
  const normalized = mcIdLower.trim().toLowerCase();
  if (!normalized || (await isReservedIdentifier(normalized))) {
    throw new Error('無法刪除此帳號');
  }
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'accounts', normalized));
    batch.delete(doc(db, 'account_secrets', normalized));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `accounts/${normalized}`);
  }
}
