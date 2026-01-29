import { User, Message, MessageStatus } from '../types';

const API_URL = 'http://localhost:3001';
const LOCAL_MSG_KEY = 'ao_guest_messages';

const api = async (endpoint: string, method: string = 'GET', body?: any) => {
  try {
    const options: RequestInit = {
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (body) options.body = JSON.stringify(body);
    
    const res = await fetch(`${API_URL}${endpoint}`, options);
    if (!res.ok) throw new Error('API Error');
    return await res.json();
  } catch (err) {
    console.error(`Error fetching ${endpoint}:`, err);
    return null;
  }
};

// --- Users ---
export const getUsers = async (): Promise<User[]> => {
  return (await api('/users')) || [];
};

export const findUserByPhone = async (phone: string): Promise<User | undefined> => {
  const users = await getUsers();
  return users.find(u => u.phone === phone);
};

export const findUserById = async (id: string): Promise<User | undefined> => {
  return await api(`/users/${id}`);
};

export const updateUserProfile = async (userId: string, data: { name?: string, bio?: string, avatar?: string }) => {
  return await api(`/users/${userId}`, 'PUT', data);
};

export const updateUser = async (updatedUser: User) => {
  await updateUserProfile(updatedUser.id, {
    name: updatedUser.name,
    bio: updatedUser.bio,
    avatar: updatedUser.avatar
  });
};

// --- Messages with Pagination Support & Local Storage for Guests ---
export const getMessages = async (limit?: number, beforeTimestamp?: number): Promise<Message[]> => {
  // 1. Fetch server messages (needed for receiving from others)
  let url = '/messages';
  const params = [];
  if (limit) params.push(`limit=${limit}`);
  if (beforeTimestamp) params.push(`before=${beforeTimestamp}`);
  if (params.length > 0) url += `?${params.join('&')}`;
  
  const serverMessages: Message[] = (await api(url)) || [];

  // 2. Fetch local guest messages
  const localData = localStorage.getItem(LOCAL_MSG_KEY);
  const localMessages: Message[] = localData ? JSON.parse(localData) : [];

  // 3. Combine and Deduplicate
  const allMessages = [...serverMessages, ...localMessages];
  const uniqueMessages = Array.from(new Map(allMessages.map(item => [item.id, item])).values());

  // 4. Sort
  return uniqueMessages.sort((a, b) => a.timestamp - b.timestamp);
};

export const addMessage = async (msg: Message) => {
  // If user is a guest (ID starts with guest_), save locally
  if (msg.senderId.startsWith('guest_')) {
    const localData = localStorage.getItem(LOCAL_MSG_KEY);
    const localMessages: Message[] = localData ? JSON.parse(localData) : [];
    localMessages.push(msg);
    localStorage.setItem(LOCAL_MSG_KEY, JSON.stringify(localMessages));
  }

  // We still send to API to trigger the Socket for the receiver
  // In a real production "guest mode", you might send a flag to server to not persist it in main DB
  await api('/messages', 'POST', msg);
};

export const deleteMessage = async (msgId: string) => {
  // Try deleting from local first
  const localData = localStorage.getItem(LOCAL_MSG_KEY);
  if (localData) {
    let localMessages: Message[] = JSON.parse(localData);
    if (localMessages.some(m => m.id === msgId)) {
       localMessages = localMessages.filter(m => m.id !== msgId);
       localStorage.setItem(LOCAL_MSG_KEY, JSON.stringify(localMessages));
       return; // Return early if it was local
    }
  }

  await api(`/messages/${msgId}`, 'DELETE');
};

export const markConversationAsRead = async (senderId: string, receiverId: string) => {
  await api('/messages/read', 'POST', { senderId, receiverId });
};

// --- Typing ---
export const setTypingStatus = async (userId: string, receiverId: string, isTyping: boolean) => {
  await api('/typing', 'POST', { userId, receiverId, isTyping });
};

export const checkIsTyping = async (fromUserId: string, toUserId: string): Promise<boolean> => {
  // Optimizing: In real app, this should be socket-only, but keeping for compatibility
  const typingData = await api('/typing');
  if (!typingData) return false;
  const entry = typingData[fromUserId];
  if (!entry) return false;
  if (entry.to === toUserId) {
    return true;
  }
  return false;
};

// --- Blocking ---
export const toggleBlockUser = async (currentUserId: string, targetUserId: string) => {
  await api(`/users/${currentUserId}/block`, 'POST', { targetId: targetUserId });
};

// --- Auth Specific ---
export const apiLogin = async (phone: string, pass: string) => {
  try {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, password: pass })
    });
    if (res.ok) return await res.json();
    return null;
  } catch (e) { return null; }
};

export const apiRegister = async (user: User) => {
  try {
    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(user)
    });
    if (res.ok) return await res.json();
    return null;
  } catch (e) { return null; }
};

export const apiReconnect = async (userId: string, token: string) => {
  try {
    const res = await fetch(`${API_URL}/auth/reconnect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, token })
    });
    if (res.ok) return await res.json();
    return null;
  } catch (e) { return null; }
};

export const apiLogout = async (userId: string) => {
  await api('/auth/logout', 'POST', { userId });
};

// --- Signaling ---
export const sendSignal = async (from: string, to: string, type: string, data: any) => {
  await api('/signal', 'POST', { from, to, type, data });
};