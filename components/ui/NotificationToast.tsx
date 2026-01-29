import React, { useEffect, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';

interface NotificationToastProps {
  senderName: string;
  message: string;
  count: number;
  onClose: () => void;
  onClick: () => void;
}

export const NotificationToast: React.FC<NotificationToastProps> = ({ senderName, message, count, onClose, onClick }) => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(true);
    const sound = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3'); // Simple notification sound
    sound.volume = 0.5;
    sound.play().catch(e => console.log('Audio play blocked', e));

    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(onClose, 300); // Wait for animation
    }, 5000);

    return () => clearTimeout(timer);
  }, []);

  return (
    <div 
      className={`fixed top-4 left-1/2 transform -translate-x-1/2 z-50 transition-all duration-300 ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-4'}`}
    >
      <div className="bg-white dark:bg-gray-800 shadow-xl rounded-lg p-4 flex items-center gap-3 w-80 border-r-4 border-primary cursor-pointer" onClick={onClick}>
        <div className="bg-primary/10 p-2 rounded-full">
          <MessageCircle className="w-6 h-6 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex justify-between items-center">
            <h4 className="font-bold text-gray-900 dark:text-white truncate">{senderName}</h4>
            {count > 1 && <span className="bg-red-500 text-white text-xs px-2 py-0.5 rounded-full">{count}</span>}
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-300 truncate">{message}</p>
        </div>
        <button 
          onClick={(e) => { e.stopPropagation(); setVisible(false); setTimeout(onClose, 300); }}
          className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};