import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from './firebaseConfig.js';

export const USER_ROLES = {
  ADMIN: 'Admin',
  SUPERVISOR: 'Supervisor',
  SWEEPER: 'Sweeper',
};

export const ALL_ROLES = [
  USER_ROLES.ADMIN,
  USER_ROLES.SUPERVISOR,
  USER_ROLES.SWEEPER,
];

export function mapFirebaseAuthError(error) {
  if (!error || !error.code) {
    return error?.message || 'An unexpected authentication error occurred.';
  }

  switch (error.code) {
    case 'auth/api-key-not-valid':
    case 'auth/invalid-api-key':
      return 'Firebase API key is missing or invalid. Configure the VITE_FIREBASE_* environment variables.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This user account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email address or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Check your internet connection.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in your Firebase Authentication console.';
    default:
      return error.message || 'Authentication failed. Please try again.';
  }
}

export function parseUserProfile(user) {
  if (!user) {
    return { fullName: '', role: USER_ROLES.ADMIN };
  }

  const rawName = user.displayName || '';
  const parts = rawName.split('|');

  if (parts.length === 2 && ALL_ROLES.includes(parts[1])) {
    return {
      fullName: parts[0].trim(),
      role: parts[1],
    };
  }

  return {
    fullName: rawName || user.email?.split('@')[0] || 'User',
    role: USER_ROLES.ADMIN,
  };
}

export async function loginWithEmail(email, password) {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase is not configured yet. Configure the VITE_FIREBASE_* environment variables.'
    );
  }
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function registerWithEmail({ fullName, email, password, role }) {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase is not configured yet. Configure the VITE_FIREBASE_* environment variables.'
    );
  }
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const selectedRole = ALL_ROLES.includes(role) ? role : USER_ROLES.SWEEPER;
  const cleanName = fullName.trim();

  await updateProfile(credential.user, {
    displayName: `${cleanName}|${selectedRole}`,
  });

  return credential.user;
}

export async function sendPasswordReset(email) {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase is not configured yet. Configure the VITE_FIREBASE_* environment variables.'
    );
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser() {
  await signOut(auth);
}
