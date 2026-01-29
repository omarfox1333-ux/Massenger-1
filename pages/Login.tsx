import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Link, useNavigate } from 'react-router-dom'; // Using HashRouter under hood
import { MessageSquare, Lock, Phone, User as UserIcon } from 'lucide-react';

export const Login = () => {
  const { login, loginAsGuest } = useAuth();
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!phone || !password) {
      setError('يرجى ملء جميع الحقول');
      setLoading(false);
      return;
    }

    const success = await login(phone, password);
    if (success) {
      navigate('/chat');
    } else {
      setError('بيانات الدخول غير صحيحة');
    }
    setLoading(false);
  };

  const handleGuestLogin = async () => {
    setLoading(true);
    const success = await loginAsGuest();
    if (success) {
      navigate('/chat');
    } else {
      setError('فشل الدخول كزائر');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 dark:bg-gray-900 px-4">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-8">
        <div className="flex flex-col items-center mb-8">
          <div className="bg-primary/10 p-4 rounded-full mb-4">
            <MessageSquare className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">A&O Messenger</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2">تسجيل الدخول للمتابعة</p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="relative">
            <Input
              label="رقم الهاتف"
              placeholder="01000000000"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="pl-10 text-left"
              dir="ltr"
            />
            <Phone className="w-5 h-5 text-gray-400 absolute top-[34px] left-3" />
          </div>

          <div className="relative">
            <Input
              label="كلمة المرور"
              type="password"
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-10 text-left"
              dir="ltr"
            />
            <Lock className="w-5 h-5 text-gray-400 absolute top-[34px] left-3" />
          </div>

          {error && (
            <div className="bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 p-3 rounded-lg text-sm mb-4">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <Button type="submit" fullWidth disabled={loading}>
              {loading ? 'جاري التحقق...' : 'تسجيل الدخول'}
            </Button>
            
            <div className="relative flex py-2 items-center">
              <div className="flex-grow border-t border-gray-300 dark:border-gray-700"></div>
              <span className="flex-shrink-0 mx-4 text-gray-400 text-xs">أو</span>
              <div className="flex-grow border-t border-gray-300 dark:border-gray-700"></div>
            </div>

            <Button type="button" variant="secondary" fullWidth onClick={handleGuestLogin} disabled={loading}>
              <UserIcon className="w-4 h-4 ml-2" />
              الدخول كزائر
            </Button>
          </div>

          <div className="mt-6 text-center text-sm text-gray-600 dark:text-gray-400">
            ليس لديك حساب؟{' '}
            <Link to="/register" className="text-primary hover:underline font-medium">
              إنشاء حساب جديد
            </Link>
          </div>
          
          <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-900/20 rounded text-xs text-blue-700 dark:text-blue-300 text-center">
            <p className="font-bold mb-1">حساب تجريبي للتجربة:</p>
            <p dir="ltr">Phone: 01000000000</p>
            <p dir="ltr">Pass: 123</p>
          </div>
        </form>
      </div>
    </div>
  );
};