import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { notifyToast } from '../utils/toastNotifications.ts';

interface AuthState {
  configured: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  role: 'admin' | 'host-admin' | 'user' | null;
  isAdmin: boolean;
  isHostAdmin: boolean;
  userId?: string;
  email?: string;
  emailVerified: boolean;
  getToken: () => Promise<string | null>;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  openSignIn: () => void;
  openPasswordReset: (email?: string) => void;
  openRegister: (accountType?: 'player' | 'host') => void;
}

interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  role: 'admin' | 'host-admin' | 'user';
}

interface AuthResponse {
  configured?: boolean;
  token?: string;
  user?: AuthUser | null;
  email?: string;
  message?: string;
  error?: string;
  verificationRequired?: boolean;
  signInRequired?: boolean;
  resetToken?: string;
}

const AuthContext = createContext<AuthState>({
  configured: false,
  isLoaded: false,
  isSignedIn: false,
  role: null,
  isAdmin: false,
  isHostAdmin: false,
  emailVerified: false,
  getToken: async () => null,
  signIn: async () => {
    throw new Error('The account service is unavailable.');
  },
  signOut: async () => undefined,
  openSignIn: () => undefined,
  openPasswordReset: () => undefined,
  openRegister: () => undefined,
});

type AuthDialogMode =
  | 'sign-in'
  | 'register'
  | 'verify'
  | 'forgot-password'
  | 'verify-reset-code'
  | 'set-new-password';

async function postAuthRequest(path: string, body: Record<string, string>): Promise<AuthResponse> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the account service. Check that the application server is running.');
  }
  let result: AuthResponse;
  try {
    result = (await response.json()) as AuthResponse;
  } catch {
    throw new Error(
      `The account service returned an invalid response (HTTP ${response.status}). Check the server logs.`
    );
  }
  if (!response.ok) {
    const error = new Error(result.error || 'Account request failed.') as Error & {
      verificationRequired?: boolean;
      signInRequired?: boolean;
      email?: string;
    };
    error.verificationRequired = result.verificationRequired;
    error.signInRequired = result.signInRequired;
    error.email = result.email;
    throw error;
  }
  return result;
}

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [configured, setConfigured] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<AuthDialogMode>('sign-in');
  const [registrationAccountType, setRegistrationAccountType] = useState<'player' | 'host'>('player');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      try {
        const response = await fetch('/api/auth/session', { credentials: 'same-origin' });
        const result = (await response.json()) as AuthResponse;
        if (!active) return;
        setConfigured(Boolean(response.ok && result.configured));
        if (response.ok && result.user && result.token) {
          setUser(result.user);
          setToken(result.token);
        }
      } catch {
        if (active) setConfigured(false);
      } finally {
        if (active) setIsLoaded(true);
      }
    };
    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  const openSignIn = useCallback(() => {
    setDialogMode('sign-in');
    setPasswordVisible(false);
    setResetCode('');
    setResetToken('');
    setConfirmPassword('');
    setConfirmPasswordVisible(false);
    setMessage('');
    setError('');
    setDialogOpen(true);
  }, []);

  const openRegister = useCallback((accountType: 'player' | 'host' = 'player') => {
    setDialogMode('register');
    setRegistrationAccountType(accountType);
    setPasswordVisible(false);
    setResetCode('');
    setResetToken('');
    setConfirmPassword('');
    setConfirmPasswordVisible(false);
    setMessage('');
    setError('');
    setDialogOpen(true);
  }, []);

  const openPasswordReset = useCallback((recoveryEmail = '') => {
    setDialogMode('forgot-password');
    setEmail(recoveryEmail.trim());
    setPassword('');
    setPasswordVisible(false);
    setResetCode('');
    setResetToken('');
    setConfirmPassword('');
    setConfirmPasswordVisible(false);
    setMessage('');
    setError('');
    setDialogOpen(true);
  }, []);

  const getToken = useCallback(async () => token, [token]);
  const handleExpiredSession = useCallback(() => {
    notifyToast('Your sign-in session expired. Sign in again.', 'error');
    setUser(null);
    setToken(null);
    setEmail((currentEmail) => currentEmail || user?.email || '');
    setPassword('');
    setDialogMode('sign-in');
    setError('');
    setMessage('Your sign-in session expired. Sign in again.');
    setDialogOpen(true);
  }, [user?.email]);
  const expiredSessionHandlerRef = useRef(handleExpiredSession);
  expiredSessionHandlerRef.current = handleExpiredSession;

  useEffect(() => {
    const originalFetch = window.fetch;
    const callOriginalFetch = originalFetch.bind(window);
    const authenticatedFetch: typeof window.fetch = async (input, init) => {
      const request = input instanceof Request ? input : undefined;
      const requestHeaders = new Headers(request?.headers);
      new Headers(init?.headers).forEach((value, key) => requestHeaders.set(key, value));
      const requestedToken = requestHeaders
        .get('Authorization')
        ?.match(/^Bearer\s+(.+)$/i)?.[1];
      let isCurrentAccountApiRequest = false;
      if (requestedToken && requestedToken === tokenRef.current) {
        try {
          const requestUrl = new URL(request?.url || String(input), window.location.origin);
          isCurrentAccountApiRequest =
            requestUrl.origin === window.location.origin &&
            requestUrl.pathname.startsWith('/api/') &&
            !requestUrl.pathname.startsWith('/api/auth/');
        } catch {
          isCurrentAccountApiRequest = false;
        }
      }

      const response = await callOriginalFetch(input, init);
      if (
        response.status === 401 &&
        isCurrentAccountApiRequest &&
        requestedToken === tokenRef.current
      ) {
        expiredSessionHandlerRef.current();
      }
      return response;
    };
    window.fetch = authenticatedFetch;
    return () => {
      if (window.fetch === authenticatedFetch) window.fetch = originalFetch;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let checking = false;
    const validateSession = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch('/api/auth/session', {
          credentials: 'same-origin',
        });
        if (!response.ok) {
          console.error(`Session validation failed with HTTP ${response.status}.`);
          return;
        }
        const result = (await response.json()) as AuthResponse;
        if (active && (!result.user || result.user.id !== user.id || !result.token)) {
          handleExpiredSession();
        }
      } catch (error) {
        console.error('Unable to validate the current account session.', error);
      } finally {
        checking = false;
      }
    };
    const intervalId = window.setInterval(() => void validateSession(), 30_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [handleExpiredSession, user]);

  const signIn = useCallback(async (signInEmail: string, signInPassword: string) => {
    const result = await postAuthRequest('/api/auth/sign-in', {
      email: signInEmail,
      password: signInPassword,
    });
    if (!result.user || !result.token) {
      throw new Error('Your account could not be signed in. Please try again.');
    }
    setConfigured(true);
    setUser(result.user);
    setToken(result.token);
    return result.user;
  }, []);

  const signOut = useCallback(async () => {
    let response: Response;
    try {
      response = await fetch('/api/auth/sign-out', {
        method: 'POST',
        credentials: 'same-origin',
      });
    } catch {
      throw new Error('Could not reach the account service. Check that the application server is running.');
    }
    const result = (await response.json()) as AuthResponse;
    if (!response.ok) throw new Error(result.error || 'Could not sign out.');
    setUser(null);
    setToken(null);
    setDialogMode('sign-in');
    setPassword('');
  }, []);

  const closeDialog = () => {
    setDialogOpen(false);
    setPasswordVisible(false);
    setError('');
    setMessage('');
    setPassword('');
    setVerificationCode('');
    setResetCode('');
    setResetToken('');
    setConfirmPassword('');
    setConfirmPasswordVisible(false);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (dialogMode === 'register') {
        const result = await postAuthRequest('/api/auth/register', {
          email,
          password,
          accountType: registrationAccountType,
        });
        setEmail(result.email || email.trim().toLowerCase());
        setPassword('');
        setPasswordVisible(false);
        setDialogMode('verify');
        setMessage(result.message || 'Enter the verification code sent to your email.');
      } else if (dialogMode === 'verify') {
        const result = await postAuthRequest('/api/auth/verify-email', {
          email: email.trim().toLowerCase(),
          code: verificationCode.trim(),
        });
        if (!result.user || !result.token) {
          throw new Error('Email verified, but your sign-in could not be completed. Please sign in.');
        }
        setConfigured(true);
        setUser(result.user);
        setToken(result.token);
        setDialogOpen(false);
        setPassword('');
        setVerificationCode('');
      } else if (dialogMode === 'forgot-password') {
        const result = await postAuthRequest('/api/auth/request-password-reset', {
          email: email.trim().toLowerCase(),
        });
        setEmail(email.trim().toLowerCase());
        setPassword('');
        setResetCode('');
        setResetToken('');
        setConfirmPassword('');
        setConfirmPasswordVisible(false);
        setDialogMode('verify-reset-code');
        setMessage(result.message || 'If an account exists for this email, password reset instructions have been sent.');
      } else if (dialogMode === 'verify-reset-code') {
        const result = await postAuthRequest('/api/auth/verify-password-reset-code', {
          email: email.trim().toLowerCase(),
          code: resetCode.trim(),
        });
        if (!result.resetToken) {
          throw new Error('The reset code was verified, but a reset session could not be created. Request a new code.');
        }
        setResetToken(result.resetToken);
        setResetCode('');
        setPassword('');
        setConfirmPassword('');
        setConfirmPasswordVisible(false);
        setDialogMode('set-new-password');
        setMessage('Code verified. Choose and confirm your new password.');
      } else if (dialogMode === 'set-new-password') {
        if (password !== confirmPassword) {
          throw new Error('The passwords do not match.');
        }
        const result = await postAuthRequest('/api/auth/reset-password', {
          email: email.trim().toLowerCase(),
          resetToken,
          password,
          confirmPassword,
        });
        setDialogMode('sign-in');
        setPassword('');
        setConfirmPassword('');
        setConfirmPasswordVisible(false);
        setResetToken('');
        setPasswordVisible(false);
        setMessage(result.message || 'Your password has been updated. Sign in with your new password.');
      } else {
        await signIn(email, password);
        setDialogOpen(false);
        setPassword('');
      }
    } catch (requestError) {
      const errorWithDetails = requestError as Error & {
        verificationRequired?: boolean;
        signInRequired?: boolean;
        email?: string;
      };
      setError(errorWithDetails.message);
      if (errorWithDetails.verificationRequired) {
        setEmail(errorWithDetails.email || email);
        setPassword('');
        setPasswordVisible(false);
        setVerificationCode('');
        setDialogMode('verify');
      } else if (errorWithDetails.signInRequired) {
        setEmail(errorWithDetails.email || email);
        setPassword('');
        setDialogMode('sign-in');
        setError('');
        setMessage('An account already exists with this email. Sign in to continue.');
      }
    } finally {
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await postAuthRequest('/api/auth/resend-verification', {
        email: email.trim().toLowerCase(),
      });
      setMessage(result.message || 'If that account needs verification, a code has been sent.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not send another code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError('');
    try {
      await signOut();
      setMessage('You are signed out.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  };

  const authState: AuthState = {
    configured,
    isLoaded,
    isSignedIn: Boolean(user),
    role: user?.role || null,
    isAdmin: user?.role === 'admin',
    isHostAdmin: user?.role === 'host-admin',
    userId: user?.id,
    email: user?.email,
    emailVerified: Boolean(user?.emailVerified),
    getToken,
    signIn,
    signOut,
    openSignIn,
    openPasswordReset,
    openRegister,
  };

  return (
    <AuthContext.Provider value={authState}>
      {children}
      {dialogOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="account-dialog-title"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111821] p-5 shadow-2xl sm:p-6"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="account-dialog-title" className="font-display text-xl font-bold text-white">
                  {user
                    ? 'Your account'
                    : dialogMode === 'register'
                      ? 'Create account'
                      : dialogMode === 'verify'
                        ? 'Verify your email'
                        : dialogMode === 'forgot-password'
                          ? 'Forgot password'
                          : dialogMode === 'verify-reset-code'
                            ? 'Verify reset code'
                            : dialogMode === 'set-new-password'
                              ? 'Choose a new password'
                              : 'Sign in'}
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  {user
                    ? user.email
                    : dialogMode === 'forgot-password'
                      ? 'We’ll email a reset code if an account exists.'
                      : dialogMode === 'verify-reset-code'
                        ? 'Enter the code sent to your email to continue.'
                        : dialogMode === 'set-new-password'
                          ? 'Your code is verified. Set and confirm your new password.'
                          : 'Ball Out Soccer account'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDialog}
                aria-label="Close account dialog"
                className="rounded-lg px-2 py-1 text-xl leading-none text-slate-400 hover:bg-white/10 hover:text-white"
              >
                ×
              </button>
            </div>

            {user ? (
              <div className="space-y-4">
                <p className="text-sm text-emerald-300">Your email is verified.</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSignOut()}
                  className="w-full rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-50"
                >
                  {busy ? 'Please wait…' : 'Sign out'}
                </button>
              </div>
            ) : (
              <>
                <form onSubmit={handleSubmit} className="space-y-4">
                  <label className="block text-sm text-slate-300">
                    Email
                    <input
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      readOnly={
                        dialogMode === 'verify' ||
                        dialogMode === 'verify-reset-code' ||
                        dialogMode === 'set-new-password'
                      }
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-white outline-none focus:border-emerald-400"
                    />
                  </label>
                  {(dialogMode === 'sign-in' ||
                    dialogMode === 'register' ||
                    dialogMode === 'set-new-password') && (
                    <label className="block text-sm text-slate-300">
                      {dialogMode === 'set-new-password' ? 'New password' : 'Password'}
                      <div className="relative mt-1.5">
                        <input
                          type={passwordVisible ? 'text' : 'password'}
                          autoComplete={dialogMode === 'sign-in' ? 'current-password' : 'new-password'}
                          required
                          minLength={dialogMode === 'register' || dialogMode === 'set-new-password' ? 12 : undefined}
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 pr-11 text-white outline-none focus:border-emerald-400"
                        />
                        <button
                          type="button"
                          aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                          aria-pressed={passwordVisible}
                          onClick={() => setPasswordVisible((visible) => !visible)}
                          className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                        >
                          {passwordVisible ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {(dialogMode === 'register' || dialogMode === 'set-new-password') && (
                        <span className="mt-1 block text-xs text-slate-500">Use at least 12 characters.</span>
                      )}
                    </label>
                  )}
                  {dialogMode === 'set-new-password' && (
                    <label className="block text-sm text-slate-300">
                      Confirm new password
                      <div className="relative mt-1.5">
                        <input
                          type={confirmPasswordVisible ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={12}
                          value={confirmPassword}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          className="w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 pr-11 text-white outline-none focus:border-emerald-400"
                        />
                        <button
                          type="button"
                          aria-label={confirmPasswordVisible ? 'Hide confirmed password' : 'Show confirmed password'}
                          aria-pressed={confirmPasswordVisible}
                          onClick={() => setConfirmPasswordVisible((visible) => !visible)}
                          className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-lg text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 cursor-pointer"
                        >
                          {confirmPasswordVisible ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </label>
                  )}
                  {(dialogMode === 'verify' || dialogMode === 'verify-reset-code') && (
                    <label className="block text-sm text-slate-300">
                      {dialogMode === 'verify' ? 'Six-digit verification code' : 'Six-digit password reset code'}
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        value={dialogMode === 'verify' ? verificationCode : resetCode}
                        onChange={(event) => {
                          const code = event.target.value.replace(/\D/g, '').slice(0, 6);
                          if (dialogMode === 'verify') setVerificationCode(code);
                          else setResetCode(code);
                        }}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 tracking-[0.3em] text-white outline-none focus:border-emerald-400"
                      />
                    </label>
                  )}
                  {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
                  {message && <p role="status" className="text-sm text-emerald-300">{message}</p>}
                  <button
                    type="submit"
                    disabled={busy || !isLoaded}
                    className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                  >
                    {busy
                      ? 'Please wait…'
                      : dialogMode === 'register'
                        ? 'Create account'
                        : dialogMode === 'verify'
                          ? 'Verify and sign in'
                          : dialogMode === 'forgot-password'
                            ? 'Send reset code'
                            : dialogMode === 'verify-reset-code'
                              ? 'Verify code'
                              : dialogMode === 'set-new-password'
                                ? 'Update password'
                                : 'Sign in'}
                  </button>
                </form>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                  {dialogMode === 'verify' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void resendVerification()}
                        disabled={busy}
                        className="text-emerald-300 hover:text-emerald-200 disabled:opacity-50"
                      >
                        Resend code
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDialogMode('sign-in');
                          setPasswordVisible(false);
                          setError('');
                          setMessage('');
                        }}
                        className="text-slate-400 hover:text-white"
                      >
                        Back to sign in
                      </button>
                    </>
                  ) :
                  dialogMode === 'forgot-password' ||
                  dialogMode === 'verify-reset-code' ||
                  dialogMode === 'set-new-password' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDialogMode('sign-in');
                        setPassword('');
                        setConfirmPassword('');
                        setConfirmPasswordVisible(false);
                        setResetCode('');
                        setResetToken('');
                        setPasswordVisible(false);
                        setError('');
                        setMessage('');
                      }}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      Back to sign in
                    </button>
                  ) : dialogMode === 'register' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDialogMode('sign-in');
                        setPasswordVisible(false);
                        setError('');
                        setMessage('');
                      }}
                      className="text-emerald-300 hover:text-emerald-200 cursor-pointer"
                    >
                      Already have an account? Sign in
                    </button>
                  ) : (
                    <div className="flex w-full items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setDialogMode('register');
                          setPasswordVisible(false);
                          setError('');
                          setMessage('');
                        }}
                        className="text-emerald-300 hover:text-emerald-200 cursor-pointer"
                      >
                        Create an account
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDialogMode('forgot-password');
                          setPassword('');
                          setPasswordVisible(false);
                          setError('');
                          setMessage('');
                        }}
                        className="text-slate-400 hover:text-white cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </AuthContext.Provider>
  );
};

interface SignInButtonProps {
  children: React.ReactElement<{ onClick?: React.MouseEventHandler }>;
  mode?: 'modal';
}

export const SignInButton: React.FC<SignInButtonProps> = ({ children }) => {
  const auth = useContext(AuthContext);
  return React.cloneElement(children, {
    onClick: (event) => {
      children.props.onClick?.(event);
      auth.openSignIn();
    },
  });
};

export const useAppAuth = () => useContext(AuthContext);
