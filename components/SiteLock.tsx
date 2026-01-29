import React, { useState, useEffect } from 'react';
import { Input } from './ui/Input';
import { Button } from './ui/Button';
import { ShieldCheck, Lock } from 'lucide-react';
import { setCookie, getCookie } from '../services/cookieService';

const SITE_PASS = "SMSM01553111462";
const LOCK_COOKIE = "ao_site_access";

export const SiteLock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const access = getCookie(LOCK_COOKIE);
    if (access === 'granted') {
      setIsUnlocked(true);
    }
  }, []);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (password === SITE_PASS) {
      setCookie(LOCK_COOKIE, 'granted', 30); // 30 days access
      setIsUnlocked(true);
    } else {
      setError('كلمة المرور غير صحيحة');
    }
  };

  if (isUnlocked) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-900 text-white p-4">
      <div className="bg-gray-800 p-8 rounded-2xl shadow-2xl max-w-md w-full text-center border border-gray-700">
        <div className="bg-primary/20 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-6">
          <ShieldCheck className="w-8 h-8 text-primary" />
        </div>
        <h1 className="text-2xl font-bold mb-2">منطقة محمية</h1>
        <p className="text-gray-400 mb-6 text-sm">أدخل رمز الوصول الخاص بالموقع للمتابعة</p>
        
        <form onSubmit={handleUnlock}>
          <div className="relative mb-4 text-right">
             <Input 
               type="password" 
               placeholder="رمز الدخول" 
               value={password}
               onChange={e => setPassword(e.target.value)}
               className="pl-10 text-center tracking-widest"
               dir="ltr"
             />
             <Lock className="w-5 h-5 text-gray-400 absolute top-[10px] left-3" />
          </div>
          {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
          <Button type="submit" fullWidth>دخول</Button>
        </form>
      </div>
    </div>
  );
};