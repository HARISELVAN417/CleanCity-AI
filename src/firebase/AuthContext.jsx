import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from '../services/apiClient.js';
import { isFirebaseConfigured } from './firebaseConfig.js';
import {
  loginWithEmail as firebaseLogin,
  logoutUser as firebaseLogout,
  mapFirebaseAuthError,
  registerWithEmail as firebaseRegister,
  sendPasswordReset as firebaseResetPassword,
  USER_ROLES,
} from './authService.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest('/auth/me');
      setCurrentUser(data.user || null);
      return data.user || null;
    } catch {
      setCurrentUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrapSession() {
      await refreshUser();
      if (active) {
        setAuthLoading(false);
      }
    }
    bootstrapSession();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  async function login(email, password) {
    if (isFirebaseConfigured) {
      let fbUser = null;
      try {
        fbUser = await firebaseLogin(email, password);
      } catch (fbError) {
        // Fallback to backend password auth for accounts created locally before Firebase setup
        try {
          const data = await apiRequest('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          });
          setAuthToken(data.token || '');
          setCurrentUser(data.user);
          return { ok: true, user: data.user };
        } catch (localError) {
          const friendly =
            fbError?.code && fbError.code.startsWith('auth/')
              ? mapFirebaseAuthError(fbError)
              : localError?.message || fbError?.message || 'Unable to sign in.';
          return { ok: false, error: friendly };
        }
      }

      try {
        const idToken = await fbUser.getIdToken();
        const data = await apiRequest('/auth/firebase-sync', {
          method: 'POST',
          body: JSON.stringify({ idToken }),
        });
        setAuthToken(data.token || '');
        setCurrentUser(data.user);
        return { ok: true, user: data.user };
      } catch (syncError) {
        return {
          ok: false,
          error: syncError?.message || 'Unable to complete sign-in with the server.',
        };
      }
    }

    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(data.token || '');
      setCurrentUser(data.user);
      return { ok: true, user: data.user };
    } catch (error) {
      return {
        ok: false,
        error: error?.message || 'Unable to sign in. Please check your credentials.',
      };
    }
  }

  async function register({ fullName, email, password, role }) {
    try {
      if (isFirebaseConfigured) {
        const fbUser = await firebaseRegister({ fullName, email, password, role });
        const idToken = await fbUser.getIdToken();
        const data = await apiRequest('/auth/firebase-sync', {
          method: 'POST',
          body: JSON.stringify({ idToken, fullName, role }),
        });
        setAuthToken(data.token || '');
        setCurrentUser(data.user);
        return { ok: true, user: data.user };
      }

      const data = await apiRequest('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password, role }),
      });
      setAuthToken(data.token || '');
      setCurrentUser(data.user);
      return { ok: true, user: data.user };
    } catch (error) {
      const friendly =
        error?.code && error.code.startsWith('auth/')
          ? mapFirebaseAuthError(error)
          : error?.message || 'Unable to create account.';
      return { ok: false, error: friendly };
    }
  }

  async function resetPassword(email) {
    try {
      if (isFirebaseConfigured) {
        await firebaseResetPassword(email);
      } else {
        await apiRequest('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
      }
      return { ok: true };
    } catch (error) {
      const friendly =
        error?.code && error.code.startsWith('auth/')
          ? mapFirebaseAuthError(error)
          : error?.message || 'Unable to send reset instructions.';
      return { ok: false, error: friendly };
    }
  }

  async function logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
      if (isFirebaseConfigured) {
        await firebaseLogout();
      }
    } catch {
      // Clear local session state even if network call fails
    } finally {
      setAuthToken('');
      setCurrentUser(null);
    }
    return { ok: true };
  }

  const activeRole = currentUser?.role || USER_ROLES.SWEEPER;
  const displayName = currentUser?.fullName || '';

  const value = {
    currentUser,
    setCurrentUser,
    refreshUser,
    authLoading,
    displayName,
    activeRole,
    isFirebaseConfigured,
    login,
    register,
    resetPassword,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
