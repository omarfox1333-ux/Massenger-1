import React, { useState, useEffect, useRef, memo, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getUsers, getMessages, addMessage, deleteMessage, markConversationAsRead, toggleBlockUser, findUserById } from '../services/mockDb';
import { User, Message, MessageType } from '../types';
import { useNavigate, useLocation } from 'react-router-dom';
import { LogOut, Moon, Sun, Search, Send, ArrowRight, Paperclip, Mic, Image as ImageIcon, Video, X, MoreVertical, Trash2, Check, CheckCheck, Lock, Play, Phone, Video as VideoIcon, MicOff, PhoneOff, Camera, CameraOff, Wallpaper, Edit3, AlertTriangle, Loader2 } from 'lucide-react';
import { NotificationToast } from '../components/ui/NotificationToast';
import { io, Socket } from 'socket.io-client';
import { confirmAlert } from 'react-confirm-alert';

// --- Optimizations: Memoized Message Component ---
const StatusIcon = ({ status, isMe }: { status: string, isMe: boolean }) => {
  if (!isMe) return null;
  if (status === 'read') return <CheckCheck className="w-4 h-4 text-blue-500" />;
  if (status === 'delivered') return <CheckCheck className="w-4 h-4 text-gray-400" />;
  // Fallback for sent or unknown
  return <Check className="w-4 h-4 text-gray-400" />;
};

const formatTime = (ts: number) => new Date(ts).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

const formatLastSeen = (timestamp?: number) => {
  if (!timestamp) return 'غير متاح';
  const date = new Date(timestamp);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday = yesterday.toDateString() === date.toDateString();
  
  if (isToday) return `آخر ظهور اليوم ${date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;
  if (isYesterday) return `آخر ظهور أمس ${date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`;
  return `آخر ظهور ${date.toLocaleDateString('ar-EG')}`;
};

const formatDuration = (totalSeconds: number) => {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};

// Memoized Bubble to prevent unnecessary re-renders
const MessageBubble = memo(({ msg, isMe, onDelete, onMediaClick }: { msg: Message, isMe: boolean, onDelete: (id: string) => void, onMediaClick: (url: string, type: 'image' | 'video') => void }) => {
  const renderContent = () => {
    switch (msg.type) {
      case 'image': return <img src={msg.content} alt="image" className="max-w-full rounded-lg max-h-64 object-cover cursor-pointer" onClick={() => onMediaClick(msg.content, 'image')} />;
      case 'video': return <div className="relative cursor-pointer" onClick={() => onMediaClick(msg.content, 'video')}><video src={msg.content} className="max-w-full rounded-lg max-h-64 bg-black" /><div className="absolute inset-0 flex items-center justify-center bg-black/30"><Play className="w-12 h-12 text-white" /></div></div>;
      case 'audio': return <audio src={msg.content} controls className="min-w-[200px] h-8" />;
      default: return <p className="mb-1 leading-relaxed whitespace-pre-wrap text-base">{msg.content}</p>;
    }
  };

  return (
    <div className={`flex group ${isMe ? 'justify-start' : 'justify-end'} mb-2`}>
      {isMe && <button onClick={(e) => { e.stopPropagation(); onDelete(msg.id); }} className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-red-500 hover:bg-red-100 rounded self-center mx-2"><Trash2 className="w-4 h-4" /></button>}
      <div className={`max-w-[75%] md:max-w-[60%] rounded-lg px-2 py-1 shadow-sm text-sm relative ${isMe ? 'bg-[#d9fdd3] dark:bg-[#005c4b] text-gray-900 dark:text-gray-100 rounded-tr-none' : 'bg-white dark:bg-[#202c33] text-gray-900 dark:text-gray-100 rounded-tl-none'}`}>
        {renderContent()}
        <div className="flex justify-end items-center gap-1 mt-1 select-none"><span className={`text-[10px] ${isMe ? 'text-gray-500 dark:text-gray-300' : 'text-gray-400'}`}>{formatTime(msg.timestamp)}</span>{isMe && <StatusIcon status={msg.status} isMe={isMe} />}</div>
      </div>
    </div>
  );
}, (prev, next) => prev.msg.id === next.msg.id && prev.msg.status === next.msg.status);

// --- Media Fallback Strategy ---
const getMediaStream = async (type: CallType): Promise<MediaStream> => {
  const constraintsLevels = [
    { audio: { echoCancellation: true, noiseSuppression: true }, video: type === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false },
    { audio: true, video: type === 'video' ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } : false },
    { audio: true, video: type === 'video' ? true : false }
  ];
  for (const constraints of constraintsLevels) {
    try {
      // @ts-ignore
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e) { console.warn("Fallback media constraint failed", e); }
  }
  throw new Error("Could not access camera/microphone.");
};

// WebRTC Configuration
const rtcConfig = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  bundlePolicy: 'max-bundle' as RTCBundlePolicy,
};

type CallType = 'audio' | 'video' | null;

export const Chat = () => {
  const { currentUser, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  
  // Messaging State (Infinite Scroll)
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  
  const [newMessage, setNewMessage] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  
  const [isTyping, setIsTyping] = useState(false);
  const [isRemoteTyping, setIsRemoteTyping] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [activeNotification, setActiveNotification] = useState<{sender: string, text: string, count: number} | null>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [viewingMedia, setViewingMedia] = useState<{url: string, type: 'image' | 'video'} | null>(null);
  const [chatBackground, setChatBackground] = useState<string | null>(localStorage.getItem('chat_bg'));
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [isSecure, setIsSecure] = useState(true);

  // Call State
  const [callStatus, setCallStatus] = useState<{
    active: boolean;
    type: CallType;
    incoming: boolean;
    callerName?: string;
    callerId?: string;
    signal?: any;
  }>({ active: false, type: null, incoming: false });
  
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);

  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<number | null>(null);
  const socket = useRef<any>(null);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      setIsSecure(false);
    }
  }, []);

  useEffect(() => {
    const savedNicknames = localStorage.getItem(`nicknames_${currentUser?.id}`);
    if (savedNicknames) setNicknames(JSON.parse(savedNicknames));
  }, [currentUser]);

  // --- Socket & Initialization ---
  useEffect(() => {
    if (currentUser) {
      // Connect with reconnection options
      socket.current = io('http://localhost:3001', {
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
      });

      // Function to register the socket
      const registerUser = () => {
        if(currentUser && socket.current) {
          socket.current.emit('register', { userId: currentUser.id, token: currentUser.sessionToken });
        }
      };

      // Register immediately on 'connect' event to handle re-connections properly
      socket.current.on('connect', registerUser);
      
      // If already connected (rare race condition), register now
      if(socket.current.connected) registerUser();

      socket.current.on('force_logout', () => {
        alert('تم تسجيل الخروج لأن حسابك فُتح من جهاز آخر.');
        logout();
        navigate('/login');
      });

      // Real-time Message Receipt
      socket.current.on('receive_message', (msg: Message) => {
        // 1. Immediately confirm delivery
        socket.current.emit('message_delivered', { messageId: msg.id, senderId: msg.senderId });

        // 2. Update UI
        setSelectedUser(currSelected => {
            if (currSelected && currSelected.id === msg.senderId) {
                setMessages(prev => {
                    if (prev.some(m => m.id === msg.id)) return prev;
                    return [...prev, msg].sort((a,b) => a.timestamp - b.timestamp);
                });
                
                // 3. Mark as read immediately if chat is currently open
                socket.current.emit('message_read', { senderId: msg.senderId, receiverId: currentUser.id });
                markConversationAsRead(msg.senderId, currentUser.id); // HTTP fallback
            } else {
                setAllUsers(prevUsers => {
                   const sender = prevUsers.find(u => u.id === msg.senderId);
                   if (sender) {
                      setActiveNotification({
                        sender: sender.name,
                        text: msg.type === 'text' ? msg.content : 'أرسل ملف وسائط 📎',
                        count: 1
                      });
                   }
                   return prevUsers;
                });
            }
            return currSelected;
        });
      });

      // Listen for status updates (Sent -> Delivered -> Read)
      socket.current.on('message_status_update', ({ messageId, status }: { messageId: string, status: string }) => {
        setMessages(prev => prev.map(m => m.id === messageId ? { ...m, status: status as any } : m));
      });

      socket.current.on('typing_status', (data: any) => {
        setSelectedUser(currSelected => {
           if (currSelected && currSelected.id === data.from) setIsRemoteTyping(data.isTyping);
           return currSelected;
        });
      });

      socket.current.on('call-made', (data: any) => {
        if (!callStatus.active) {
          setCallStatus({ active: true, type: data.type, incoming: true, callerName: data.name, callerId: data.from, signal: data.signal });
        }
      });

      socket.current.on('call-answered', async (data: any) => {
        if (peerConnection.current) await peerConnection.current.setRemoteDescription(new RTCSessionDescription(data.signal));
      });

      socket.current.on('ice-candidate-received', async (data: any) => {
        if (peerConnection.current && data.candidate) await peerConnection.current.addIceCandidate(new RTCIceCandidate(data.candidate));
      });

      socket.current.on('call-ended', () => endCallCleanUp());
      socket.current.on('user_status_change', (data: any) => {
        setAllUsers(prev => prev.map(u => u.id === data.userId ? { ...u, isOnline: data.isOnline, lastSeen: data.lastSeen || u.lastSeen } : u));
      });
    }
    return () => { if (socket.current) socket.current.disconnect(); };
  }, [currentUser, callStatus.active]); 

  const getDisplayName = (user: User) => nicknames[user.id] || user.name;

  // --- Initial Chat Load ---
  useEffect(() => {
    if (!selectedUser || !currentUser) return;

    const loadInitialMessages = async () => {
        setLoadingHistory(true);
        // Initial load: Fetch last 30 messages
        const allMsgs = await getMessages(30);
        const chatMsgs = allMsgs.filter(m => 
            (m.senderId === currentUser.id && m.receiverId === selectedUser.id) ||
            (m.senderId === selectedUser.id && m.receiverId === currentUser.id)
        ).sort((a, b) => a.timestamp - b.timestamp);
        
        setMessages(chatMsgs);
        setHasMore(chatMsgs.length >= 10);
        setLoadingHistory(false);
        
        // Scroll to bottom
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'auto' }), 100);

        // Mark unread messages as Read logic
        const hasUnread = chatMsgs.some(m => m.receiverId === currentUser.id && m.status !== 'read');
        if (hasUnread) {
           // Socket Emit for real-time update on sender's side
           socket.current.emit('message_read', { senderId: selectedUser.id, receiverId: currentUser.id });
           // HTTP Call for persistence
           await markConversationAsRead(selectedUser.id, currentUser.id);
        }
    };

    loadInitialMessages();
    setIsRemoteTyping(false);
    
  }, [selectedUser, currentUser]);

  // --- Infinite Scroll Logic ---
  const handleScroll = async (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight } = e.currentTarget;
    
    // If scrolled to top and not loading and has more messages
    if (scrollTop === 0 && !loadingHistory && hasMore && messages.length > 0) {
        setLoadingHistory(true);
        const oldestMsgTime = messages[0].timestamp;
        
        // Fetch older messages
        const olderMsgs = await getMessages(20, oldestMsgTime);
        const chatOlderMsgs = olderMsgs.filter(m => 
            (m.senderId === currentUser!.id && m.receiverId === selectedUser!.id) ||
            (m.senderId === selectedUser!.id && m.receiverId === currentUser!.id)
        ).sort((a, b) => a.timestamp - b.timestamp);

        if (chatOlderMsgs.length < 1) {
            setHasMore(false);
            setLoadingHistory(false);
            return;
        }

        // Prepend and Maintain Scroll Position
        const currentScrollHeight = scrollHeight;
        setMessages(prev => {
            // Deduplicate just in case
            const combined = [...chatOlderMsgs, ...prev];
            const unique = Array.from(new Map(combined.map(item => [item.id, item])).values());
            return unique.sort((a,b) => a.timestamp - b.timestamp);
        });

        // Restore scroll position after render
        requestAnimationFrame(() => {
            if (chatContainerRef.current) {
                chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight - currentScrollHeight;
            }
        });

        setLoadingHistory(false);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent, type: MessageType = 'text', content: string = newMessage) => {
    if (e) e.preventDefault();
    if ((!content.trim() && type === 'text') || !currentUser || !selectedUser) return;
    if (selectedUser.blockedUsers?.includes(currentUser.id)) { alert('لا يمكنك إرسال رسائل لهذا المستخدم'); return; }

    const msg: Message = {
      id: 'm_' + Date.now() + Math.random().toString(36).substr(2, 9),
      senderId: currentUser.id,
      receiverId: selectedUser.id,
      content: content,
      type: type,
      status: 'sent', 
      timestamp: Date.now()
    };

    // Optimistic UI Update
    setMessages(prev => [...prev, msg]);
    setNewMessage('');
    setShowAttachMenu(false);
    socket.current.emit('typing', { to: selectedUser.id, isTyping: false });
    setIsTyping(false);
    
    // Scroll to bottom
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);

    await addMessage(msg);
  };

  // --- Other Logic (Call, Typing, Etc - Mostly Unchanged) ---
  const handleSetNickname = () => {
    if (!selectedUser) return;
    const current = nicknames[selectedUser.id] || '';
    confirmAlert({
      customUI: ({ onClose }) => {
        let val = current;
        return (
          <div className='bg-white dark:bg-gray-800 p-6 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 w-80'>
            <h1 className="text-lg font-bold mb-4 dark:text-white">تأكيد التعديلات</h1>
            <input defaultValue={current} placeholder="اسم مستعار" className="w-full p-2 border rounded mb-4 dark:bg-gray-700 dark:text-white" onChange={(e) => val = e.target.value} />
            <div className="flex gap-2 justify-end">
              <button onClick={onClose} className="px-4 py-2 text-gray-500">إلغاء</button>
              <button onClick={() => {
                const newNicknames = { ...nicknames, [selectedUser.id]: val };
                setNicknames(newNicknames);
                localStorage.setItem(`nicknames_${currentUser?.id}`, JSON.stringify(newNicknames));
                onClose();
              }} className="px-4 py-2 bg-primary text-white rounded">حفظ</button>
            </div>
          </div>
        );
      }
    });
    setShowUserMenu(false);
  };

  const handleSetWallpaper = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const bg = reader.result as string;
        setChatBackground(bg);
        localStorage.setItem('chat_bg', bg);
      };
      reader.readAsDataURL(file);
    }
    setShowUserMenu(false);
  };

  const initializePeerConnection = () => {
    const pc = new RTCPeerConnection(rtcConfig);
    pc.onicecandidate = (event) => {
      if (event.candidate && selectedUser) {
        const targetId = callStatus.incoming ? callStatus.callerId : selectedUser.id;
        socket.current.emit('ice-candidate', { to: targetId, candidate: event.candidate });
      }
    };
    pc.ontrack = (event) => {
      setRemoteStream(event.streams[0]);
    };
    peerConnection.current = pc;
    return pc;
  };

  const startCall = async (type: CallType) => {
    if (!selectedUser) return;
    if (!isSecure && window.location.hostname !== 'localhost') {
        alert("لا يمكن إجراء مكالمات فيديو/صوت عبر شبكة غير آمنة (HTTP).");
        return;
    }
    try {
      const stream = await getMediaStream(type);
      setLocalStream(stream);
      setCallStatus({ active: true, type, incoming: false });
      const pc = initializePeerConnection();
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.current.emit('call-user', { userToCall: selectedUser.id, signalData: offer, from: currentUser?.id, name: currentUser?.name, type: type });
    } catch (err: any) { alert(`تعذر الوصول للوسائط: ${err.message}`); }
  };

  const answerCall = async () => {
    if (!callStatus.signal || !callStatus.callerId) return;
    try {
      const stream = await getMediaStream(callStatus.type);
      setLocalStream(stream);
      const pc = initializePeerConnection();
      stream.getTracks().forEach(track => pc.addTrack(track, stream));
      await pc.setRemoteDescription(new RTCSessionDescription(callStatus.signal));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.current.emit('answer-call', { signal: answer, to: callStatus.callerId });
      setCallStatus(prev => ({ ...prev, incoming: false }));
    } catch (err) { endCall(); }
  };

  const endCall = () => {
    const targetId = callStatus.incoming ? callStatus.callerId : selectedUser?.id;
    if (targetId) socket.current.emit('end-call', { to: targetId });
    endCallCleanUp();
  };

  const endCallCleanUp = () => {
    if (peerConnection.current) { peerConnection.current.close(); peerConnection.current = null; }
    if (localStream) { localStream.getTracks().forEach(track => track.stop()); setLocalStream(null); }
    setRemoteStream(null);
    setCallStatus({ active: false, type: null, incoming: false });
  };

  const toggleMute = () => {
    if (localStream) {
      localStream.getAudioTracks().forEach(track => track.enabled = !track.enabled);
      setIsMuted(!isMuted);
    }
  };

  const toggleCamera = () => {
    if (localStream) {
      localStream.getVideoTracks().forEach(track => track.enabled = !track.enabled);
      setIsCameraOff(!isCameraOff);
    }
  };

  useEffect(() => { if (localVideoRef.current && localStream) { localVideoRef.current.srcObject = localStream; localVideoRef.current.setAttribute('playsinline', 'true'); } }, [localStream, callStatus.active]);
  useEffect(() => { if (remoteVideoRef.current && remoteStream) { remoteVideoRef.current.srcObject = remoteStream; remoteVideoRef.current.setAttribute('playsinline', 'true'); } }, [remoteStream, callStatus.active]);

  useEffect(() => {
    const refreshUsers = async () => {
      const users = await getUsers();
      if (currentUser) setAllUsers(users.filter(u => u.id !== currentUser.id));
    };
    refreshUsers();
    // Keep user list polling for online status, but increase interval
    const interval = setInterval(refreshUsers, 20000); 
    if (location.state?.startChatWith) findUserById(location.state.startChatWith).then(target => { if (target) setSelectedUser(target); });
    return () => clearInterval(interval);
  }, [currentUser, location.state]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setNewMessage(val);
    if (currentUser && selectedUser) {
        if (!isTyping) { setIsTyping(true); socket.current.emit('typing', { to: selectedUser.id, isTyping: true }); }
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = window.setTimeout(() => { setIsTyping(false); socket.current.emit('typing', { to: selectedUser.id, isTyping: false }); }, 2000);
    }
  };

  const startRecordingMsg = async () => {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];
        mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
        mediaRecorder.start();
        setIsRecording(true);
        setRecordingTime(0);
        timerIntervalRef.current = window.setInterval(() => setRecordingTime(p => p + 1), 1000);
    } catch { alert('الميكروفون غير متاح'); }
  };

  const stopRecordingMsg = (send: boolean) => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      if (send) {
        mediaRecorderRef.current.onstop = () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const reader = new FileReader();
          reader.readAsDataURL(audioBlob);
          reader.onloadend = () => handleSendMessage(undefined, 'audio', reader.result as string);
        };
      }
    }
    setIsRecording(false);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
  };

  const deleteMessageAction = (id: string) => {
    confirmAlert({ title: 'تأكيد', message: 'حذف الرسالة؟', buttons: [{ label: 'نعم', onClick: () => { deleteMessage(id); setMessages(prev => prev.filter(m => m.id !== id)); } }, { label: 'لا' }] });
  };

  const filteredUsers = allUsers.filter(u => u.name.toLowerCase().includes(searchTerm.toLowerCase()) || u.phone.includes(searchTerm));
  const amIBlocked = selectedUser && currentUser && selectedUser.blockedUsers?.includes(currentUser.id);

  return (
    <div className="flex h-screen overflow-hidden bg-gray-100 dark:bg-gray-900 font-sans">
      
      {!isSecure && (
        <div className="fixed top-0 left-0 w-full bg-red-600 text-white text-xs p-1 text-center z-[200] font-bold flex items-center justify-center gap-2">
           <AlertTriangle className="w-4 h-4" />
           تحذير: أنت تستخدم اتصال غير آمن (HTTP). الكاميرا والمايكروفون لن يعملا.
        </div>
      )}

      {viewingMedia && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4">
          <button onClick={() => setViewingMedia(null)} className="absolute top-4 right-4 p-2 text-white hover:bg-white/20 rounded-full"><X className="w-8 h-8" /></button>
          <div className="max-w-4xl max-h-[80vh] w-full flex items-center justify-center">
            {viewingMedia.type === 'image' ? <img src={viewingMedia.url} className="max-w-full max-h-full object-contain" /> : <video src={viewingMedia.url} controls autoPlay className="max-w-full max-h-full" />}
          </div>
        </div>
      )}

      {/* CALL OVERLAY */}
      {callStatus.active && (
        <div className="fixed inset-0 z-[100] bg-gray-900 flex flex-col items-center justify-center overflow-hidden">
          {callStatus.incoming ? (
            <div className="text-center animate-in fade-in zoom-in duration-300">
               <div className="w-32 h-32 rounded-full bg-gray-800 mx-auto mb-6 border-4 border-gray-700 overflow-hidden shadow-2xl relative">
                  <img src={selectedUser?.avatar} className="w-full h-full object-cover" />
               </div>
               <h2 className="text-3xl font-bold text-white mb-2">{callStatus.callerName}</h2>
               <p className="text-gray-400 mb-10 text-lg">يتصل بك {callStatus.type === 'video' ? 'فيديو' : 'صوت'}...</p>
               <div className="flex items-center gap-12">
                 <button onClick={endCall} className="bg-red-500 p-6 rounded-full hover:bg-red-600 shadow-lg hover:scale-110"><PhoneOff className="w-8 h-8 text-white" /></button>
                 <button onClick={answerCall} className="bg-green-500 p-6 rounded-full hover:bg-green-600 shadow-lg hover:scale-110 animate-bounce"><Phone className="w-8 h-8 text-white" /></button>
               </div>
            </div>
          ) : (
            <div className="w-full h-full relative bg-black">
              {callStatus.type === 'video' && <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />}
              {(!remoteStream || callStatus.type === 'audio') && (
                 <div className="absolute inset-0 flex items-center justify-center bg-gray-900">
                    <div className="text-center">
                       <div className="w-32 h-32 rounded-full overflow-hidden mx-auto mb-4 border-2 border-gray-600"><img src={selectedUser?.avatar} className="w-full h-full object-cover" /></div>
                       <h2 className="text-2xl font-bold text-white">{selectedUser?.name}</h2>
                       <p className="text-gray-400 mt-2 animate-pulse">متصل...</p>
                    </div>
                 </div>
              )}
              {callStatus.type === 'video' && localStream && (
                <div className="absolute top-4 right-4 w-32 md:w-48 aspect-[3/4] bg-gray-800 rounded-lg overflow-hidden border-2 border-white/20 shadow-2xl">
                  <video ref={localVideoRef} autoPlay muted playsInline className={`w-full h-full object-cover ${isCameraOff ? 'hidden' : ''}`} />
                  {isCameraOff && <div className="w-full h-full flex items-center justify-center text-gray-500"><CameraOff /></div>}
                </div>
              )}
              <div className="absolute bottom-8 left-1/2 transform -translate-x-1/2 flex items-center gap-6 bg-gray-900/80 backdrop-blur-md px-8 py-4 rounded-full border border-white/10 shadow-2xl">
                 <button onClick={toggleMute} className={`p-4 rounded-full ${isMuted ? 'bg-white text-gray-900' : 'bg-gray-700/50 text-white'}`}>{isMuted ? <MicOff /> : <Mic />}</button>
                 {callStatus.type === 'video' && <button onClick={toggleCamera} className={`p-4 rounded-full ${isCameraOff ? 'bg-white text-gray-900' : 'bg-gray-700/50 text-white'}`}>{isCameraOff ? <CameraOff /> : <Camera />}</button>}
                 <button onClick={endCall} className="bg-red-600 p-4 rounded-full text-white hover:bg-red-700 shadow-lg"><PhoneOff className="w-8 h-8" /></button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Notifications */}
      {activeNotification && (
        <NotificationToast senderName={activeNotification.sender} message={activeNotification.text} count={activeNotification.count} onClose={() => setActiveNotification(null)} onClick={async () => {
             const u = await findUserById(allUsers.find(user => user.name === activeNotification.sender)?.id || '');
             if (u) setSelectedUser(u);
             setActiveNotification(null);
          }}
        />
      )}

      {/* Sidebar */}
      <div className={`w-full md:w-[400px] flex flex-col border-l border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 ${selectedUser ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-4 bg-gray-100 dark:bg-gray-800 flex items-center justify-between shadow-sm z-10 shrink-0 h-16">
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/profile', {state: {user: currentUser}})}>
            <img src={currentUser?.avatar} className="w-10 h-10 rounded-full object-cover border-2 border-gray-200 dark:border-gray-600" />
            <span className="font-semibold text-gray-800 dark:text-white truncate max-w-[120px]">{currentUser?.name}</span>
          </div>
          <div className="flex gap-2">
            <button onClick={toggleTheme} className="p-2 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full text-gray-600 dark:text-gray-300">{theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}</button>
            <button onClick={() => { logout(); navigate('/login'); }} className="p-2 hover:bg-red-100 dark:hover:bg-red-900/30 text-red-500 rounded-full"><LogOut className="w-5 h-5" /></button>
          </div>
        </div>
        <div className="p-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900">
          <div className="relative">
            <input type="text" placeholder="بحث..." className="w-full pl-4 pr-10 py-2 bg-gray-100 dark:bg-gray-800 rounded-lg text-sm outline-none text-gray-700 dark:text-gray-200" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
            <Search className="w-4 h-4 text-gray-400 absolute right-3 top-3" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {filteredUsers.map(user => (
              <div key={user.id} onClick={() => setSelectedUser(user)} className={`flex items-center gap-3 p-4 cursor-pointer transition-colors border-b border-gray-50 dark:border-gray-800/50 hover:bg-gray-50 dark:hover:bg-gray-800 ${selectedUser?.id === user.id ? 'bg-gray-100 dark:bg-gray-800' : ''}`}>
                <div className="relative w-12 h-12 flex-shrink-0">
                  <img src={user.avatar} className="w-full h-full rounded-full object-cover" />
                  {user.isOnline && <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white dark:border-gray-900"></div>}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-gray-900 dark:text-white truncate text-base">{getDisplayName(user)}</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 truncate">{user.bio}</p>
                </div>
              </div>
          ))}
        </div>
      </div>

      {/* Chat Window */}
      {!selectedUser ? (
        <div className="hidden md:flex flex-1 flex-col items-center justify-center bg-gray-50 dark:bg-gray-950/50 border-b-[6px] border-primary">
          <div className="text-center p-8">
            <h1 className="text-3xl font-light text-gray-700 dark:text-gray-300 mb-4 mt-6">A&O Messenger</h1>
            <p className="text-gray-500 text-sm">أرسل واستقبل الرسائل دون الحاجة لإبقاء هاتفك متصلاً بالإنترنت.</p>
            <div className="mt-8 flex items-center justify-center gap-2 text-gray-400 text-xs"><Lock className="w-3 h-3" /> <span>محمية بتشفير الطرف إلى الطرف</span></div>
          </div>
        </div>
      ) : (
        <div className={`flex-1 flex flex-col h-full bg-[#efeae2] dark:bg-[#0b141a] relative ${!selectedUser ? 'hidden' : 'flex'}`}>
          {/* Chat Header */}
          <div className="px-4 py-2 bg-gray-100 dark:bg-gray-800 flex items-center justify-between shadow-sm z-10 shrink-0 h-16">
            <div className="flex items-center gap-3">
               <button onClick={() => setSelectedUser(null)} className="md:hidden p-1 text-gray-600 dark:text-gray-300"><ArrowRight className="w-6 h-6" /></button>
               <div className="flex items-center gap-3 cursor-pointer" onClick={() => navigate('/profile', {state: {user: selectedUser}})}>
                  <img src={selectedUser.avatar} className="w-10 h-10 rounded-full object-cover" />
                  <div>
                    <h3 className="font-semibold text-gray-900 dark:text-white leading-tight">{getDisplayName(selectedUser)}</h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                      {isRemoteTyping ? <span className="text-primary font-bold animate-pulse">جاري الكتابة...</span> : (amIBlocked ? '' : (selectedUser.isOnline ? 'متصل الآن' : formatLastSeen(selectedUser.lastSeen)))}
                    </p>
                  </div>
               </div>
            </div>
            
            <div className="flex items-center gap-3">
              {!amIBlocked && (
                <>
                  <button onClick={() => startCall('audio')} className="p-2 text-primary hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full"><Phone className="w-5 h-5" /></button>
                  <button onClick={() => startCall('video')} className="p-2 text-primary hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full"><VideoIcon className="w-5 h-5" /></button>
                </>
              )}
              <div className="relative">
                <button onClick={() => setShowUserMenu(!showUserMenu)} className="p-2 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full"><MoreVertical className="w-5 h-5" /></button>
                {showUserMenu && (
                  <div className="absolute top-10 left-0 w-56 bg-white dark:bg-gray-800 shadow-xl rounded-lg py-2 z-20 border border-gray-200 dark:border-gray-700">
                    <button onClick={() => navigate('/profile', {state: {user: selectedUser}})} className="w-full text-right px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 text-sm flex items-center gap-2"><ArrowRight className="w-4 h-4"/> عرض الملف</button>
                    <label className="w-full text-right px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 text-sm flex items-center gap-2 cursor-pointer">
                        <Wallpaper className="w-4 h-4" /> تغيير الخلفية
                        <input type="file" hidden accept="image/*" onChange={handleSetWallpaper} />
                    </label>
                    <button onClick={handleSetNickname} className="w-full text-right px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 text-sm flex items-center gap-2"><Edit3 className="w-4 h-4"/> تغيير الكنية</button>
                    <button onClick={() => toggleBlockUser(currentUser!.id, selectedUser.id).then(() => setShowUserMenu(false))} className="w-full text-right px-4 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 text-sm text-red-500 border-t dark:border-gray-700">حظر/إلغاء حظر</button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Messages Area with Infinite Scroll */}
          <div 
            className="flex-1 overflow-y-auto p-4 space-y-2 bg-repeat custom-scrollbar" 
            ref={chatContainerRef}
            onScroll={handleScroll}
            onClick={() => { inputRef.current?.blur(); }}
            style={{ 
              backgroundImage: chatBackground ? `url(${chatBackground})` : "url('https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png')", 
              backgroundBlendMode: theme === 'dark' && !chatBackground ? 'soft-light' : 'normal', 
              backgroundSize: chatBackground ? 'cover' : 'auto',
              backgroundColor: theme === 'dark' ? '#0b141a' : '#efeae2' 
            }}
          >
            {loadingHistory && <div className="flex justify-center p-2"><Loader2 className="animate-spin text-primary w-6 h-6" /></div>}
            
            {messages.map((msg) => (
                <MessageBubble key={msg.id} msg={msg} isMe={msg.senderId === currentUser?.id} onDelete={deleteMessageAction} onMediaClick={(url, type) => setViewingMedia({url, type})} />
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          {amIBlocked ? (
             <div className="p-4 bg-gray-200 dark:bg-gray-800 text-center text-gray-500 text-sm">لا يمكنك الرد على هذه المحادثة.</div>
          ) : (
            <div className="flex flex-col shrink-0 bg-gray-100 dark:bg-gray-800">
               {isRecording ? (
                 <div className="p-4 flex items-center gap-4 animate-in fade-in">
                    <span className="text-red-500 animate-pulse font-mono">{formatDuration(recordingTime)}</span>
                    <div className="flex-1 h-2 bg-gray-300 rounded-full overflow-hidden"><div className="h-full bg-red-500 animate-[pulse_1s_infinite]"></div></div>
                    <button onClick={() => stopRecordingMsg(false)} className="text-red-500 p-2"><Trash2 className="w-6 h-6" /></button>
                    <button onClick={() => stopRecordingMsg(true)} className="bg-primary text-white p-2 rounded-full"><Send className="w-5 h-5 ltr:ml-1 rtl:mr-1" /></button>
                 </div>
               ) : (
                 <div className="p-2 flex items-end gap-2 relative">
                    {showAttachMenu && (
                      <div className="absolute bottom-16 right-4 bg-white dark:bg-gray-700 shadow-xl rounded-xl p-3 flex flex-col gap-3 animate-in fade-in slide-in-from-bottom-4 mb-2 z-20">
                        <label className="flex items-center gap-3 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 p-2 rounded-lg"><div className="p-2 bg-purple-500 rounded-full text-white"><ImageIcon className="w-5 h-5" /></div><span className="text-gray-700 dark:text-gray-200 text-sm">صور</span><input type="file" hidden accept="image/*" onChange={(e) => { const f=e.target.files?.[0]; if(f) { const r=new FileReader(); r.onload=()=>handleSendMessage(undefined,'image',r.result as string); r.readAsDataURL(f); } }} /></label>
                        <label className="flex items-center gap-3 cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 p-2 rounded-lg"><div className="p-2 bg-red-500 rounded-full text-white"><Video className="w-5 h-5" /></div><span className="text-gray-700 dark:text-gray-200 text-sm">فيديو</span><input type="file" hidden accept="video/*" onChange={(e) => { const f=e.target.files?.[0]; if(f) { const r=new FileReader(); r.onload=()=>handleSendMessage(undefined,'video',r.result as string); r.readAsDataURL(f); } }} /></label>
                      </div>
                    )}
                    <button onClick={() => setShowAttachMenu(!showAttachMenu)} className={`p-3 rounded-full transition-all ${showAttachMenu ? 'bg-gray-300 dark:bg-gray-600 rotate-45' : 'text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700'}`}>{showAttachMenu ? <X className="w-6 h-6" /> : <Paperclip className="w-6 h-6" />}</button>
                    <div className="flex-1 bg-white dark:bg-gray-700 rounded-2xl flex items-center px-4 py-2 shadow-sm border border-transparent focus-within:border-primary/50 transition-colors">
                      <input ref={inputRef} type="text" className="flex-1 bg-transparent border-none outline-none text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-400 max-h-24 py-2" placeholder="اكتب رسالة..." value={newMessage} onChange={handleInputChange} dir="auto" />
                    </div>
                    {newMessage.trim() ? (
                       <button onClick={(e) => handleSendMessage(e, 'text')} className="p-3 rounded-full bg-primary hover:bg-primary-dark text-white shadow-md transform scale-100 transition-all"><Send className="w-5 h-5 ltr:ml-1 rtl:mr-1" /></button>
                    ) : (
                       <button onClick={startRecordingMsg} className="p-3 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-500 hover:bg-gray-300 dark:hover:bg-gray-600 shadow-md transition-all"><Mic className="w-5 h-5" /></button>
                    )}
                 </div>
               )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};