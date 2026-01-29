import express from 'express';
import cors from 'cors';
import bodyParser from 'body-parser';
import compression from 'compression'; // 1. Compression
import fs from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { randomUUID } from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  },
  pingTimeout: 60000, // Increase ping timeout to keep connection alive longer
});

const PORT = 3001;
const DB_FILE = join(__dirname, 'db.json');

// --- SECURITY: Basic Rate Limiting ---
const rateLimit = new Map();
const LIMIT_TIME = 60 * 1000; 
const MAX_REQUESTS = 200; // Increased slightly for polling

const rateLimiterMiddleware = (req, res, next) => {
  const ip = req.ip;
  const now = Date.now();
  
  if (!rateLimit.has(ip)) {
    rateLimit.set(ip, { count: 1, startTime: now });
  } else {
    const userData = rateLimit.get(ip);
    if (now - userData.startTime > LIMIT_TIME) {
      userData.count = 1;
      userData.startTime = now;
    } else {
      userData.count++;
      if (userData.count > MAX_REQUESTS) {
        return res.status(429).json({ error: "Too many requests" });
      }
    }
  }
  next();
};

app.use(cors());
app.use(compression()); // Enable Gzip Compression
app.use(bodyParser.json({ limit: '10mb' }));
app.use(rateLimiterMiddleware);

const readDb = () => {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = { users: [], messages: [], typing: {}, signals: [] };
    fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
};

const writeDb = (data) => {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
};

const sanitizeUser = (user) => {
  const { password, sessionToken, ...safeUser } = user;
  return safeUser;
};

// --- SOCKET.IO ---
let connectedUsers = {}; 

const notifySenderOfStatus = (senderId, messageId, status) => {
  const senderSocket = connectedUsers[senderId];
  if (senderSocket) {
    io.to(senderSocket).emit('message_status_update', { messageId, status });
  }
};

io.on('connection', (socket) => {
  console.log('User connected socket:', socket.id);

  socket.on('register', (data) => {
    const userId = typeof data === 'string' ? data : data.userId;
    const token = typeof data === 'string' ? null : data.token;
    
    if (!userId) return;

    // Update mapping
    connectedUsers[userId] = socket.id;

    const db = readDb();
    const user = db.users.find(u => u.id === userId);
    
    // Optional: Validate token
    if (user && user.sessionToken && token && user.sessionToken !== token) {
       socket.emit('force_logout');
       return;
    }

    if (user) {
      user.isOnline = true;
      // Mark pending messages as delivered
      let updates = false;
      db.messages.forEach(m => {
        if (m.receiverId === userId && m.status === 'sent') {
          m.status = 'delivered';
          updates = true;
          // Notify the sender that their message was delivered
          notifySenderOfStatus(m.senderId, m.id, 'delivered');
        }
      });
      
      writeDb(db);
      io.emit('user_status_change', { userId, isOnline: true });
    }
  });

  // Handle Delivery Receipt
  socket.on('message_delivered', ({ messageId, senderId }) => {
    const db = readDb();
    const msg = db.messages.find(m => m.id === messageId);
    if (msg && msg.status === 'sent') {
      msg.status = 'delivered';
      writeDb(db);
      notifySenderOfStatus(senderId, messageId, 'delivered');
    }
  });

  // Handle Read Receipt (Seen)
  socket.on('message_read', ({ senderId, receiverId }) => {
    const db = readDb();
    let updates = false;
    db.messages.forEach(m => {
      // Mark all messages from this sender to this receiver as read
      if (m.senderId === senderId && m.receiverId === receiverId && m.status !== 'read') {
        m.status = 'read';
        updates = true;
        notifySenderOfStatus(senderId, m.id, 'read');
      }
    });
    if (updates) writeDb(db);
  });

  socket.on('typing', (data) => {
    const { to, isTyping } = data;
    const receiverSocket = connectedUsers[to];
    const senderId = Object.keys(connectedUsers).find(key => connectedUsers[key] === socket.id);
    if (receiverSocket && senderId) {
      io.to(receiverSocket).emit('typing_status', { from: senderId, isTyping });
    }
  });

  socket.on('call-user', (data) => {
    const { userToCall, signalData, from, name, type } = data;
    const socketId = connectedUsers[userToCall];
    if (socketId) {
      io.to(socketId).emit('call-made', { signal: signalData, from, name, type });
    }
  });

  socket.on('answer-call', (data) => {
    const { to, signal } = data;
    const socketId = connectedUsers[to];
    if (socketId) {
      io.to(socketId).emit('call-answered', { signal });
    }
  });

  socket.on('ice-candidate', (data) => {
    const { to, candidate } = data;
    const socketId = connectedUsers[to];
    if (socketId) {
      io.to(socketId).emit('ice-candidate-received', { candidate });
    }
  });

  socket.on('end-call', (data) => {
    const { to } = data;
    const socketId = connectedUsers[to];
    if (socketId) {
      io.to(socketId).emit('call-ended');
    }
  });

  socket.on('disconnect', () => {
    const userId = Object.keys(connectedUsers).find(key => connectedUsers[key] === socket.id);
    if (userId) {
      delete connectedUsers[userId];
      const db = readDb();
      const user = db.users.find(u => u.id === userId);
      if (user) {
        user.isOnline = false;
        user.lastSeen = Date.now();
        writeDb(db);
        io.emit('user_status_change', { userId, isOnline: false, lastSeen: user.lastSeen });
      }
    }
  });
});

// --- ROUTES ---
app.post('/auth/login', (req, res) => {
  const { phone, password } = req.body;
  const db = readDb();
  const user = db.users.find(u => u.phone === phone && u.password === password);
  if (user) {
    user.sessionToken = randomUUID();
    user.isOnline = true;
    writeDb(db);
    res.json(user);
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

app.post('/auth/register', (req, res) => {
  const newUser = req.body;
  const db = readDb();
  if(!newUser.phone || !newUser.password || !newUser.name) return res.status(400).json({ error: 'Missing fields' });
  if (db.users.find(u => u.phone === newUser.phone)) return res.status(400).json({ error: 'Phone already exists' });

  newUser.id = 'u_' + Date.now();
  newUser.sessionToken = randomUUID();
  newUser.isOnline = true;
  newUser.lastSeen = Date.now();
  newUser.blockedUsers = [];
  db.users.push(newUser);
  writeDb(db);
  res.json(newUser);
});

app.post('/auth/reconnect', (req, res) => {
  const { userId, token } = req.body;
  const db = readDb();
  const user = db.users.find(u => u.id === userId);
  if (user && user.sessionToken === token) {
    user.isOnline = true;
    writeDb(db);
    res.json(user);
  } else {
    res.status(401).json({ error: 'Invalid session' });
  }
});

app.post('/auth/logout', (req, res) => {
  const { userId } = req.body;
  const db = readDb();
  const user = db.users.find(u => u.id === userId);
  if (user) {
    user.isOnline = false;
    user.lastSeen = Date.now();
    user.sessionToken = null;
    writeDb(db);
  }
  res.json({ success: true });
});

app.get('/users', (req, res) => {
  const db = readDb();
  res.json(db.users.map(sanitizeUser));
});

app.get('/users/:id', (req, res) => {
  const db = readDb();
  const user = db.users.find(u => u.id === req.params.id);
  res.json(user ? sanitizeUser(user) : null);
});

app.put('/users/:id', (req, res) => {
  const userId = req.params.id;
  const { name, bio, avatar } = req.body;
  const db = readDb();
  const userIndex = db.users.findIndex(u => u.id === userId);
  if (userIndex !== -1) {
    if (name) db.users[userIndex].name = name;
    if (bio) db.users[userIndex].bio = bio;
    if (avatar) db.users[userIndex].avatar = avatar;
    writeDb(db);
    res.json(sanitizeUser(db.users[userIndex]));
  } else {
    res.status(404).json({ error: 'User not found' });
  }
});

app.post('/users/:id/block', (req, res) => {
  const { targetId } = req.body;
  const userId = req.params.id;
  const db = readDb();
  const user = db.users.find(u => u.id === userId);
  if (user) {
    if (!user.blockedUsers) user.blockedUsers = [];
    if (user.blockedUsers.includes(targetId)) {
      user.blockedUsers = user.blockedUsers.filter(id => id !== targetId);
    } else {
      user.blockedUsers.push(targetId);
    }
    writeDb(db);
    res.json(sanitizeUser(user));
  } else {
    res.status(404).json({ error: 'User not found' });
  }
});

// 2. Pagination & Optimization
app.get('/messages', (req, res) => {
  const db = readDb();
  const { limit, before } = req.query;
  
  let msgs = db.messages;
  
  if (before) {
    msgs = msgs.filter(m => m.timestamp < parseInt(before));
  }
  
  if (limit) {
    const l = parseInt(limit);
    // Get the *last* L messages for initial load
    msgs = msgs.slice(-l);
  }
  
  res.json(msgs);
});

app.post('/messages', (req, res) => {
  const msg = req.body;
  if (msg.type === 'text' && msg.content) {
     msg.content = msg.content.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  const db = readDb();
  msg.timestamp = Date.now();
  msg.status = 'sent';
  
  // Real-time: If receiver is connected, mark as delivered immediately?
  // No, follow protocol: Emitted -> Receiver ACKs -> Server updates to delivered -> Sender notified
  // But for better UX, if we know they are online, we can optimistic check
  // However, strict protocol is safer.
  
  db.messages.push(msg);
  writeDb(db);

  // REAL-TIME: Emit message to receiver via Socket.io
  const receiverSocket = connectedUsers[msg.receiverId];
  if (receiverSocket) {
    io.to(receiverSocket).emit('receive_message', msg);
  }
  
  res.json(msg);
});

app.delete('/messages/:id', (req, res) => {
  const db = readDb();
  db.messages = db.messages.filter(m => m.id !== req.params.id);
  writeDb(db);
  res.json({ success: true });
});

app.post('/messages/read', (req, res) => {
  // Legacy HTTP fallback
  const { senderId, receiverId } = req.body;
  const db = readDb();
  let changed = false;
  db.messages.forEach(m => {
    if (m.senderId === senderId && m.receiverId === receiverId && m.status !== 'read') {
      m.status = 'read';
      changed = true;
      notifySenderOfStatus(senderId, m.id, 'read');
    }
  });
  if (changed) writeDb(db);
  res.json({ success: true });
});

httpServer.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});