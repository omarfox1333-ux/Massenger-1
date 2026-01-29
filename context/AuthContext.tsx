import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { apiLogin, apiRegister, apiLogout, apiReconnect } from '../services/mockDb';
import { setCookie, getCookie, eraseCookie } from '../services/cookieService';

interface AuthContextType {
  currentUser: User | null;
  login: (phone: string, pass: string) => Promise<boolean>;
  loginAsGuest: () => Promise<boolean>;
  register: (user: Omit<User, 'id'>) => Promise<boolean>;
  logout: () => void;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Initialize and check session on mount
  useEffect(() => {
    const checkSession = async () => {
      const userId = getCookie('ao_user_id');
      const token = getCookie('ao_token');
      const isGuest = getCookie('ao_is_guest');
      
      if (isGuest === 'true' && userId) {
        // Restore guest session from local storage
        const savedGuest = localStorage.getItem('ao_guest_profile');
        if (savedGuest) {
          setCurrentUser(JSON.parse(savedGuest));
        } else {
          // Guest data lost? Logout
          logout();
        }
      } else if (userId && token) {
        // Validate session with server
        const user = await apiReconnect(userId, token);
        if (user) {
          setCurrentUser(user);
        } else {
          // Invalid session, clear cookies
          logout();
        }
      } else if (userId) {
          // Fallback cleanup if token missing
          logout();
      }
      setIsLoading(false);
    };
    checkSession();
  }, []);

  const login = async (phone: string, pass: string): Promise<boolean> => {
    const user = await apiLogin(phone, pass);
    if (user) {
      setCurrentUser(user);
      setCookie('ao_user_id', user.id, 7);
      if (user.sessionToken) setCookie('ao_token', user.sessionToken, 7);
      eraseCookie('ao_is_guest');
      return true;
    }
    return false;
  };

  const loginAsGuest = async (): Promise<boolean> => {
    const guestId = `guest_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
    const guestUser: User = {
      id: guestId,
      name: `زائر ${Math.floor(Math.random() * 1000)}`,
      phone: '0000000000',
      bio: 'وضع الزائر - الرسائل تحفظ محلياً فقط',
      avatar: `https://ui-avatars.com/api/?name=Guest&background=e5e7eb&color=374151`,
      isOnline: true,
      isGuest: true,
      blockedUsers: []
    };

    setCurrentUser(guestUser);
    localStorage.setItem('ao_guest_profile', JSON.stringify(guestUser));
    setCookie('ao_user_id', guestUser.id, 1); // 1 day guest session
    setCookie('ao_is_guest', 'true', 1);
    return true;
  };

  const register = async (userData: Omit<User, 'id'>): Promise<boolean> => {
    // Pass placeholder ID/params, server handles ID generation
    const userToRegister = { ...userData, id: '', blockedUsers: [] };
    const user = await apiRegister(userToRegister as User);
    
    if (user) {
      setCurrentUser(user);
      setCookie('ao_user_id', user.id, 7);
      if (user.sessionToken) setCookie('ao_token', user.sessionToken, 7);
      eraseCookie('ao_is_guest');
      return true;
    }
    return false;
  };

  const logout = () => {
    if (currentUser && !currentUser.isGuest) {
      apiLogout(currentUser.id);
    }
    eraseCookie('ao_user_id');
    eraseCookie('ao_token');
    eraseCookie('ao_is_guest');
    eraseCookie('ao_session_token');
    localStorage.removeItem('ao_guest_profile');
    setCurrentUser(null);
  };

  return (
    <AuthContext.Provider value={{ currentUser, login, loginAsGuest, register, logout, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};