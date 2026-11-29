import React, { createContext, useContext } from 'react';
import {
  ClerkProvider,
  useAuth,
  useUser,
} from '@clerk/react';

interface AuthState {
  configured: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  userId?: string;
  email?: string;
  emailVerified: boolean;
  getToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthState>({
  configured: false,
  isLoaded: true,
  isSignedIn: false,
  emailVerified: false,
  getToken: async () => null,
});

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const ClerkStateBridge: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const { user } = useUser();
  const primaryEmail = user?.primaryEmailAddress;

  return (
    <AuthContext.Provider
      value={{
        configured: true,
        isLoaded,
        isSignedIn: Boolean(isSignedIn),
        userId: userId || undefined,
        email: primaryEmail?.emailAddress,
        emailVerified: primaryEmail?.verification?.status === 'verified',
        getToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) =>
  publishableKey ? (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkStateBridge>{children}</ClerkStateBridge>
    </ClerkProvider>
  ) : (
    <AuthContext.Provider
      value={{
        configured: false,
        isLoaded: true,
        isSignedIn: false,
        emailVerified: false,
        getToken: async () => null,
      }}
    >
      {children}
    </AuthContext.Provider>
  );

export const useAppAuth = () => useContext(AuthContext);
