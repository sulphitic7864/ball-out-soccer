import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface AuthState {
  configured: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  role: 'admin' | 'user' | null;
  isAdmin: boolean;
  userId?: string;
  email?: string;
  emailVerified: boolean;
  getToken: () => Promise<string | null>;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  openSignIn: () => void;
  openRegister: () => void;
}

interface AuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  role: 'admin' | 'user';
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
}

const AuthContext = createContext<AuthState>({
  configured: false,
  isLoaded: false,
  isSignedIn: false,
  role: null,
  isAdmin: false,
  emailVerified: false,
  getToken: async () => null,
  signIn: async () => {
    throw new Error('The account service is unavailable.');
  },
  signOut: async () => undefined,
  openSignIn: () => undefined,
  openRegister: () => undefined,
});

type AuthDialogMode = 'sign-in' | 'register' | 'verify';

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
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState<AuthDialogMode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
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
    setMessage('');
    setError('');
    setDialogOpen(true);
  }, []);

  const openRegister = useCallback(() => {
    setDialogMode('register');
    setPasswordVisible(false);
    setMessage('');
    setError('');
    setDialogOpen(true);
  }, []);

  const getToken = useCallback(async () => token, [token]);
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
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (dialogMode === 'register') {
        const result = await postAuthRequest('/api/auth/register', { email, password });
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
    userId: user?.id,
    email: user?.email,
    emailVerified: Boolean(user?.emailVerified),
    getToken,
    signIn,
    signOut,
    openSignIn,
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
                  {user ? 'Your account' : dialogMode === 'register' ? 'Create account' : dialogMode === 'verify' ? 'Verify your email' : 'Sign in'}
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  {user ? user.email : 'Ball Out Soccer account'}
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
                      readOnly={dialogMode === 'verify'}
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 text-white outline-none focus:border-emerald-400"
                    />
                  </label>
                  {dialogMode !== 'verify' && (
                    <label className="block text-sm text-slate-300">
                      Password
                      <div className="relative mt-1.5">
                        <input
                          type={passwordVisible ? 'text' : 'password'}
                          autoComplete={dialogMode === 'register' ? 'new-password' : 'current-password'}
                          required
                          minLength={dialogMode === 'register' ? 12 : undefined}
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
                      {dialogMode === 'register' && (
                        <span className="mt-1 block text-xs text-slate-500">Use at least 12 characters.</span>
                      )}
                    </label>
                  )}
                  {dialogMode === 'verify' && (
                    <label className="block text-sm text-slate-300">
                      Six-digit code
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                        value={verificationCode}
                        onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#090D12] px-3 py-2.5 tracking-[0.3em] text-white outline-none focus:border-emerald-400"
                      />
                    </label>
                  )}
                  {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
                  {message && <p role="status" className="text-sm text-emerald-300">{message}</p>}
                  <button
                    type="submit"
                    disabled={busy || !isLoaded}
                    className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {busy ? 'Please wait…' : dialogMode === 'register' ? 'Create account' : dialogMode === 'verify' ? 'Verify and sign in' : 'Sign in'}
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
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDialogMode(dialogMode === 'register' ? 'sign-in' : 'register');
                        setPasswordVisible(false);
                        setError('');
                        setMessage('');
                      }}
                      className="text-emerald-300 hover:text-emerald-200"
                    >
                      {dialogMode === 'register' ? 'Already have an account? Sign in' : 'Create an account'}
                    </button>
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
