export interface User {
  id: string;
  name: string;
  phone: string;
  bio: string;
  avatar: string;
  password?: string;
  sessionToken?: string; // Unique session token for Single Session enforcement
  isOnline?: boolean;
  lastSeen?: number;
  blockedUsers?: string[]; // Array of user IDs blocked by this user
  isGuest?: boolean;
}

export type MessageType = 'text' | 'image' | 'video' | 'audio';
export type MessageStatus = 'sent' | 'delivered' | 'read';

export interface Message {
  id: string;
  senderId: string;
  receiverId: string;
  content: string; // Text content or Base64 URL for media
  type: MessageType;
  status: MessageStatus;
  timestamp: number;
}

export interface ChatSession {
  userId: string;
  lastMessage: string;
  lastMessageTime: number;
  unreadCount: number;
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
}