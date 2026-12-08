import { UserProfile, UserRole, UserRoleCredentials } from '../types';

export interface SavedLoginHint {
  id: string;
  username: string;
  role: UserRole;
  organizationName: string;
  displayName: string;
  updatedAt: number;
}

const SAVED_LOGINS_KEY = 'foodbridge_saved_logins_v1';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

async function derivePbkdf2Hex(password: string, salt: Uint8Array): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(salt).buffer;
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

export async function hashRolePassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  window.crypto.getRandomValues(salt);
  const derivedHex = await derivePbkdf2Hex(password, salt);
  return `${bytesToHex(salt)}:${derivedHex}`;
}

export async function verifyRolePassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [saltHex, expectedHex] = storedHash.split(':');
  if (!saltHex || !expectedHex) return false;
  const derivedHex = await derivePbkdf2Hex(password, hexToBytes(saltHex));
  if (derivedHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < derivedHex.length; i += 1) {
    diff |= derivedHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

export function getSavedLoginHints(): SavedLoginHint[] {
  try {
    const raw = window.localStorage.getItem(SAVED_LOGINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedLoginHint =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.username === 'string' &&
          (item.role === 'donor' || item.role === 'ngo' || item.role === 'admin')
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function saveLoginHint(hint: Omit<SavedLoginHint, 'id' | 'updatedAt'>): SavedLoginHint[] {
  const cleanUsername = hint.username.trim().slice(0, 60);
  if (!cleanUsername) return getSavedLoginHints();
  const id = `${hint.role}:${cleanUsername.toLowerCase()}`;
  const existing = getSavedLoginHints().filter((item) => item.id !== id);
  const next: SavedLoginHint[] = [
    {
      id,
      username: cleanUsername,
      role: hint.role,
      organizationName: (hint.organizationName || cleanUsername).trim().slice(0, 140),
      displayName: (hint.displayName || cleanUsername).trim().slice(0, 100),
      updatedAt: Date.now(),
    },
    ...existing,
  ].slice(0, 8);
  try {
    window.localStorage.setItem(SAVED_LOGINS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeSavedLoginHint(id: string): SavedLoginHint[] {
  const next = getSavedLoginHints().filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(SAVED_LOGINS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearAllSavedLoginHints(): SavedLoginHint[] {
  try {
    window.localStorage.removeItem(SAVED_LOGINS_KEY);
  } catch {
    // Ignore storage quota errors
  }
  return [];
}

export function getEffectiveRoles(profile: UserProfile | null): UserRole[] {
  if (!profile) return [];
  const raw = Array.isArray(profile.roles) && profile.roles.length > 0 ? profile.roles : [profile.role];
  const unique = Array.from(new Set(raw));
  if (!unique.includes(profile.role)) unique.unshift(profile.role);
  return unique;
}

export function getRoleHash(creds: UserRoleCredentials | null, role: UserRole): string {
  if (!creds) return '';
  if (role === 'donor') return creds.donorHash || '';
  if (role === 'ngo') return creds.ngoHash || '';
  return creds.adminHash || '';
}

export function getRoleUsername(creds: UserRoleCredentials | null, role: UserRole): string {
  if (!creds) return '';
  if (role === 'donor') return creds.donorUsername || '';
  if (role === 'ngo') return creds.ngoUsername || '';
  return creds.adminUsername || '';
}

export function getRoleDisplayLabel(role: UserRole): string {
  if (role === 'admin') return 'Admin';
  if (role === 'ngo') return 'NGO / Charity';
  return 'Food Donor';
}

export function emailToInviteId(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 128);
}

export function normalizeEmailForHash(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeAddressForHash(fullAddress: string): string {
  return fullAddress.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(new Uint8Array(digest));
}

export async function getEmailHashId(email: string): Promise<string> {
  const normalized = normalizeEmailForHash(email);
  if (!normalized) return '';
  return `email_${await sha256Hex(normalized)}`;
}

export async function getAddressHashId(fullAddress: string): Promise<string> {
  const normalized = normalizeAddressForHash(fullAddress);
  if (!normalized) return '';
  return `addr_${await sha256Hex(normalized)}`;
}

export async function getContactHashIds(
  email: string,
  fullAddress: string
): Promise<{ emailHashId: string; addrHashId: string }> {
  const [emailHashId, addrHashId] = await Promise.all([
    getEmailHashId(email),
    getAddressHashId(fullAddress),
  ]);
  return { emailHashId, addrHashId };
}

export interface PendingRedirectAuth {
  mode: 'login' | 'signup';
  role: UserRole;
  username: string;
  password: string;
  saveLoginDetails: boolean;
  displayName: string;
  organizationName: string;
  phone: string;
  city: string;
  fullAddress: string;
  ngoRegistrationId: string;
  createdAt: number;
}

const PENDING_REDIRECT_KEY = 'foodbridge_pending_redirect_auth_v1';
const PENDING_REDIRECT_TTL_MS = 5 * 60 * 1000;

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone
  );
  return matchStandalone || iosStandalone;
}

export function savePendingRedirectAuth(
  payload: Omit<PendingRedirectAuth, 'createdAt'>
): void {
  try {
    const record: PendingRedirectAuth = {
      ...payload,
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(PENDING_REDIRECT_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors
  }
}

export function hasPendingRedirectAuth(): boolean {
  try {
    const raw = window.sessionStorage.getItem(PENDING_REDIRECT_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<PendingRedirectAuth>;
    if (
      !parsed ||
      typeof parsed.createdAt !== 'number' ||
      Date.now() - parsed.createdAt > PENDING_REDIRECT_TTL_MS
    ) {
      window.sessionStorage.removeItem(PENDING_REDIRECT_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function consumePendingRedirectAuth(): PendingRedirectAuth | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_REDIRECT_KEY);
    window.sessionStorage.removeItem(PENDING_REDIRECT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingRedirectAuth>;
    if (
      !parsed ||
      typeof parsed.createdAt !== 'number' ||
      Date.now() - parsed.createdAt > PENDING_REDIRECT_TTL_MS ||
      (parsed.mode !== 'login' && parsed.mode !== 'signup') ||
      (parsed.role !== 'donor' && parsed.role !== 'ngo' && parsed.role !== 'admin') ||
      typeof parsed.username !== 'string' ||
      typeof parsed.password !== 'string'
    ) {
      return null;
    }
    return {
      mode: parsed.mode,
      role: parsed.role,
      username: parsed.username,
      password: parsed.password,
      saveLoginDetails: Boolean(parsed.saveLoginDetails),
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
      organizationName:
        typeof parsed.organizationName === 'string' ? parsed.organizationName : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      city: typeof parsed.city === 'string' ? parsed.city : '',
      fullAddress: typeof parsed.fullAddress === 'string' ? parsed.fullAddress : '',
      ngoRegistrationId:
        typeof parsed.ngoRegistrationId === 'string' ? parsed.ngoRegistrationId : '',
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}
