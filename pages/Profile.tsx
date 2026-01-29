import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { User } from '../types';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { ArrowRight, Phone, MessageCircle, Info, Edit2, Check, X, Upload } from 'lucide-react';
import { updateUserProfile } from '../services/mockDb';
import { useAuth } from '../context/AuthContext';
import { confirmAlert } from 'react-confirm-alert';

export const Profile = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  
  // Determine if it's my profile or someone else's
  const passedUser = location.state?.user as User;
  const isMe = currentUser?.id === passedUser?.id;
  const [user, setUser] = useState<User>(passedUser);

  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    name: user?.name || '',
    bio: user?.bio || '',
    avatar: user?.avatar || ''
  });

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100 dark:bg-gray-900">
        <div className="text-center">
          <p className="text-xl text-gray-600 dark:text-gray-400 mb-4">مستخدم غير موجود</p>
          <Button onClick={() => navigate('/chat')}>العودة للشات</Button>
        </div>
      </div>
    );
  }

  const handleSave = () => {
    confirmAlert({
      customUI: ({ onClose }) => {
        return (
          <div className='bg-white dark:bg-gray-800 p-6 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 text-center'>
            <h1 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">تأكيد التعديلات</h1>
            <p className="mb-6 text-gray-600 dark:text-gray-400">هل أنت متأكد من حفظ التغييرات على ملفك الشخصي؟</p>
            <div className="flex gap-4 justify-center">
              <Button 
                variant="secondary"
                onClick={onClose}
              >
                إلغاء
              </Button>
              <Button
                onClick={async () => {
                  const updated = await updateUserProfile(user.id, editForm);
                  if (updated) {
                    setUser(updated);
                    setIsEditing(false);
                  }
                  onClose();
                }}
              >
                حفظ
              </Button>
            </div>
          </div>
        );
      }
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setEditForm(prev => ({ ...prev, avatar: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-900 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-xl overflow-hidden relative">
        {/* Header/Banner Area */}
        <div className="h-32 bg-primary relative">
          <button 
            onClick={() => navigate(-1)} 
            className="absolute top-4 right-4 text-white hover:bg-white/20 p-2 rounded-full transition-colors z-10"
          >
            <ArrowRight className="w-6 h-6" />
          </button>
          
          {isMe && !isEditing && (
            <button 
              onClick={() => setIsEditing(true)}
              className="absolute top-4 left-4 text-white hover:bg-white/20 p-2 rounded-full transition-colors z-10"
              title="تعديل"
            >
              <Edit2 className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Profile Content */}
        <div className="px-8 pb-8">
          <div className="relative -mt-16 mb-6 flex justify-center group">
            <div className="w-32 h-32 rounded-full border-4 border-white dark:border-gray-800 overflow-hidden bg-gray-200 relative">
              <img src={isEditing ? editForm.avatar : user.avatar} alt={user.name} className="w-full h-full object-cover" />
              
              {isEditing && (
                <label className="absolute inset-0 bg-black/50 flex items-center justify-center cursor-pointer hover:bg-black/60 transition-colors">
                   <Upload className="w-8 h-8 text-white" />
                   <input type="file" className="hidden" accept="image/*" onChange={handleFileChange} />
                </label>
              )}
            </div>
          </div>

          {isEditing ? (
            <div className="space-y-4 mb-6">
              <Input 
                label="الاسم" 
                value={editForm.name} 
                onChange={e => setEditForm(prev => ({...prev, name: e.target.value}))}
              />
              <Input 
                label="السيرة الذاتية" 
                value={editForm.bio} 
                onChange={e => setEditForm(prev => ({...prev, bio: e.target.value}))}
              />
              <div className="flex gap-2 justify-center mt-4">
                 <Button variant="secondary" onClick={() => { setIsEditing(false); setEditForm({name: user.name, bio: user.bio, avatar: user.avatar}); }}>
                   <X className="w-4 h-4 ml-2" /> إلغاء
                 </Button>
                 <Button onClick={handleSave}>
                   <Check className="w-4 h-4 ml-2" /> حفظ
                 </Button>
              </div>
            </div>
          ) : (
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{user.name}</h2>
              <p className="text-gray-500 dark:text-gray-400 mt-1" dir="ltr">{user.phone}</p>
            </div>
          )}

          {!isEditing && (
            <div className="space-y-6">
              <div className="flex items-start gap-4 p-4 bg-gray-50 dark:bg-gray-700/50 rounded-xl">
                <Info className="w-6 h-6 text-primary mt-1" />
                <div>
                  <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">السيرة الذاتية</h3>
                  <p className="text-gray-800 dark:text-gray-200 leading-relaxed">
                    {user.bio}
                  </p>
                </div>
              </div>

              {!isMe && (
                <div className="grid grid-cols-2 gap-4">
                  <Button 
                    variant="outline" 
                    className="w-full"
                    onClick={() => navigate('/chat', { state: { startChatWith: user.id } })}
                  >
                    <MessageCircle className="w-5 h-5 ml-2" />
                    مراسلة
                  </Button>
                  <Button variant="secondary" className="w-full cursor-default">
                    <Phone className="w-5 h-5 ml-2" />
                    اتصال
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};