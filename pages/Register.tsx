import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, Upload, User, Phone, Lock, FileText } from 'lucide-react';

export const Register = () => {
  const { register } = useAuth();
  const navigate = useNavigate();
  
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    password: '',
    bio: '',
    avatar: ''
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, avatar: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    if (!formData.name || !formData.phone || !formData.password) {
      setError('يرجى ملء الحقول الأساسية');
      setLoading(false);
      return;
    }

    const success = await register({
      name: formData.name,
      phone: formData.phone,
      password: formData.password,
      bio: formData.bio || 'مستخدم جديد في A&O',
      avatar: formData.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(formData.name)}&background=random`
    });

    if (success) {
      navigate('/chat');
    } else {
      setError('رقم الهاتف مستخدم بالفعل');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 dark:bg-gray-900 px-4 py-8">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-8">
        <div className="flex flex-col items-center mb-6">
          <div className="bg-primary/10 p-4 rounded-full mb-4">
            <UserPlus className="w-8 h-8 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">إنشاء حساب جديد</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="w-24 h-24 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden border-2 border-primary">
                {formData.avatar ? (
                  <img src={formData.avatar} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400">
                    <User className="w-10 h-10" />
                  </div>
                )}
              </div>
              <label className="absolute bottom-0 right-0 bg-primary text-white p-2 rounded-full cursor-pointer hover:bg-primary-dark transition-colors shadow-lg">
                <Upload className="w-4 h-4" />
                <input type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
              </label>
            </div>
          </div>

          <div className="relative">
             <Input
                name="name"
                label="الاسم الكامل"
                placeholder="أحمد محمد"
                value={formData.name}
                onChange={handleChange}
                className="pl-10"
             />
             <User className="w-5 h-5 text-gray-400 absolute top-[34px] left-3" />
          </div>

          <div className="relative">
            <Input
                name="phone"
                label="رقم الهاتف"
                placeholder="010xxxxxxx"
                value={formData.phone}
                onChange={handleChange}
                dir="ltr"
                className="pl-10 text-left"
            />
             <Phone className="w-5 h-5 text-gray-400 absolute top-[34px] left-3" />
          </div>

          <div className="relative">
             <Input
                name="password"
                type="password"
                label="كلمة المرور"
                placeholder="••••••"
                value={formData.password}
                onChange={handleChange}
                dir="ltr"
                className="pl-10 text-left"
             />
             <Lock className="w-5 h-5 text-gray-400 absolute top-[34px] left-3" />
          </div>

          <div className="relative">
             <Input
                name="bio"
                label="السيرة الذاتية"
                placeholder="حالة قصيرة..."
                value={formData.bio}
                onChange={handleChange}
                className="pl-10"
             />
             <FileText className="w-5 h-5 text-gray-400 absolute top-[34px] left-3" />
          </div>

          {error && (
            <div className="text-red-500 text-sm text-center bg-red-50 dark:bg-red-900/20 p-2 rounded">
              {error}
            </div>
          )}

          <Button type="submit" fullWidth disabled={loading}>
            {loading ? 'جاري الإنشاء...' : 'انضم الآن'}
          </Button>

          <div className="text-center text-sm text-gray-600 dark:text-gray-400">
            لديك حساب بالفعل؟{' '}
            <Link to="/login" className="text-primary hover:underline font-medium">
              تسجيل الدخول
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
};