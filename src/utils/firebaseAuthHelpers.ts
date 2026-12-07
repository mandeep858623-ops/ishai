import { GoogleAuthProvider, User } from 'firebase/auth';
import type { UserProfile } from '../../server/authService';

const REDIRECT_PENDING_KEY = 'ishai_pending_google_redirect_v1';
const REDIRECT_USERMODE_KEY = 'ishai_redirect_usermode_v1';
const REDIRECT_RETURN_MODAL_KEY = 'ishai_redirect_return_modal_v1';

export function buildGoogleAuthProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function buildUserProfileFromFirebaseUser(user: User): UserProfile {
  const now = new Date().toISOString();
  const createdAt = user.metadata?.creationTime
    ? new Date(user.metadata.creationTime).toISOString()
    : now;

  return {
    uid: user.uid,
    fullName: user.displayName || user.email?.split('@')[0] || 'Google User',
    email: user.email || '',
    photoURL: user.photoURL || undefined,
    role: 'user',
    createdAt,
    updatedAt: now,
  };
}

export function mapFirebaseAuthError(err: any): {
  code: string;
  message: string;
  canOfferRedirect: boolean;
} {
  const code = String(err?.code || '');
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  const inIframe = isEmbeddedIframe();

  switch (code) {
    case 'auth/unauthorized-domain':
    case 'auth/redirect-unauthorized-domain':
    case 'auth/app-not-authorized':
      return {
        code,
        message: `Domain "${hostname}" is not authorized for Google Sign-In. Add "${hostname}" in Firebase Console → Authentication → Settings → Authorized domains.`,
        canOfferRedirect: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message:
          'Google Sign-In is disabled for this Firebase project. Enable the Google provider in Firebase Console → Authentication → Sign-in method.',
        canOfferRedirect: false,
      };
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
      return {
        code,
        message: 'Invalid Firebase API key configuration detected.',
        canOfferRedirect: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: inIframe
          ? 'Google sign-in popup was blocked by your browser. Allow popups for this site or open ISHAI in a standalone browser tab.'
          : 'Google sign-in popup was blocked by your browser. Switching to full-page redirect or allow popups and try again.',
        canOfferRedirect: !inIframe,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: inIframe
          ? 'Google sign-in popup closed before finishing authentication. Allow popups/third-party cookies or open ISHAI in a standalone tab and try again.'
          : 'Google sign-in popup closed before finishing authentication. Retry or use full-page redirect sign-in below.',
        canOfferRedirect: !inIframe,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Another sign-in attempt interrupted the Google popup. Please try again.',
        canOfferRedirect: !inIframe,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message:
          'An account with this email already exists using Email/Password sign-in. Sign in with your email and password first.',
        canOfferRedirect: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error while contacting Google authentication. Check your connection and retry.',
        canOfferRedirect: false,
      };
    case 'auth/user-disabled':
      return {
        code,
        message: 'This user account has been disabled.',
        canOfferRedirect: false,
      };
    case 'auth/too-many-requests':
      return {
        code,
        message: 'Too many authentication attempts. Please wait a moment and try again.',
        canOfferRedirect: false,
      };
    case 'auth/internal-error':
      return {
        code,
        message: inIframe
          ? `Google authentication failed inside the browser (${code}). Check popup/cookie permissions or verify "${hostname}" is listed in Firebase Authorized domains.`
          : `Google authentication failed (${code}). Ensure "${hostname}" is listed in Firebase Authorized domains, or try full-page redirect below.`,
        canOfferRedirect: !inIframe,
      };
    default:
      return {
        code: code || 'auth/unknown',
        message: err?.message || 'Google Sign-In failed. Please try again.',
        canOfferRedirect: !inIframe,
      };
  }
}

export function markPendingGoogleRedirect(options?: {
  userMode?: string;
  returnModal?: string | null;
}) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
    if (options?.userMode) {
      sessionStorage.setItem(REDIRECT_USERMODE_KEY, options.userMode);
    }
    if (options?.returnModal) {
      sessionStorage.setItem(REDIRECT_RETURN_MODAL_KEY, options.returnModal);
    }
  } catch {}
}

export function hasPendingGoogleRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

export function consumePendingGoogleRedirect(): {
  pending: boolean;
  userMode: string | null;
  returnModal: string | null;
} {
  if (typeof window === 'undefined') {
    return { pending: false, userMode: null, returnModal: null };
  }
  try {
    const pending = sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';
    const userMode = sessionStorage.getItem(REDIRECT_USERMODE_KEY);
    const returnModal = sessionStorage.getItem(REDIRECT_RETURN_MODAL_KEY);
    sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    sessionStorage.removeItem(REDIRECT_USERMODE_KEY);
    sessionStorage.removeItem(REDIRECT_RETURN_MODAL_KEY);
    return { pending, userMode, returnModal };
  } catch {
    return { pending: false, userMode: null, returnModal: null };
  }
}
