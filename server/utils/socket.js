import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.js';
import User from '../models/User.js';

let io = null;

function parseCookies(cookieHeader = '') {
  const cookies = {};
  cookieHeader.split(';').forEach((part) => {
    const [k, ...v] = part.trim().split('=');
    if (k) cookies[k] = decodeURIComponent(v.join('='));
  });
  return cookies;
}

/**
 * Build a sanitized public issue payload (never leaks private citizen phone/email or internal adminNotes).
 */
export function sanitizePublicIssue(issueDoc) {
  if (!issueDoc) return null;
  const obj = typeof issueDoc.toObject === 'function' ? issueDoc.toObject() : { ...issueDoc };
  return {
    _id: obj._id,
    issueCode: obj.issueCode,
    title: obj.title,
    description: obj.description,
    category: obj.category,
    priority: obj.priority,
    status: obj.status,
    images: obj.images || [],
    location: obj.location
      ? {
          address: obj.location.address,
          state: obj.location.state,
          district: obj.location.district,
          city: obj.location.city,
          localBody: obj.location.localBody,
          ward: obj.location.ward,
          coordinates: obj.location.coordinates,
        }
      : undefined,
    geoLocation: obj.geoLocation,
    upvoteCount: obj.upvoteCount || 0,
    commentCount: obj.commentCount || 0,
    assignedDepartmentName: obj.assignedDepartmentName,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    resolvedAt: obj.resolvedAt,
  };
}

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: [
        process.env.CLIENT_URL || 'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:5000',
      ],
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    },
  });

  // Authenticate socket connection (supports Admin JWT, Citizen JWT, or public map guest)
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers?.cookie || '');
      const authToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.split(' ')[1]
          : null);

      const adminToken = socket.handshake.auth?.adminToken || cookies.ct_admin_token || authToken;
      const citizenToken = socket.handshake.auth?.citizenToken || cookies.ct_token || authToken;
      const secret = process.env.JWT_SECRET || 'civictrack_super_secret_jwt_key_2025';

      // Try Admin auth first if roleHint === 'admin' or ct_admin_token is present
      if (adminToken && (socket.handshake.auth?.role === 'admin' || cookies.ct_admin_token || authToken)) {
        try {
          const decoded = jwt.verify(adminToken, secret);
          const admin = await Admin.findById(decoded.id).select('-password');
          if (admin && admin.status === 'active') {
            socket.admin = admin;
            return next();
          }
        } catch {
          // Not an admin token — fall through to citizen check
        }
      }

      if (citizenToken) {
        try {
          const decoded = jwt.verify(citizenToken, secret);
          const user = await User.findById(decoded.id).select('-password');
          if (user) {
            socket.user = user;
            return next();
          }
        } catch {
          // Invalid token — treat as unauthenticated public viewer
        }
      }

      return next();
    } catch {
      return next();
    }
  });

  io.on('connection', (socket) => {
    // Public map room for non-PII live issue updates
    socket.join('public:issues');

    // Auto-join authorized rooms based on verified identity
    if (socket.admin) {
      const adm = socket.admin;
      if (adm.role === 'super_admin') {
        socket.join('national');
      } else if (adm.state && adm.state !== 'National' && adm.state !== 'All') {
        const stateKey = adm.state.trim().toLowerCase();
        if (adm.role === 'state_admin') {
          socket.join(`state:${stateKey}`);
        } else if (adm.district && adm.district !== 'All') {
          socket.join(`district:${stateKey}:${adm.district.trim().toLowerCase()}`);
        } else {
          socket.join(`state:${stateKey}`);
        }
      }
    } else if (socket.user) {
      socket.join(`user:${socket.user._id.toString()}`);
    }

    // Validate manual join_room requests
    socket.on('join_room', (room) => {
      if (!room || typeof room !== 'string') return;
      if (room === 'public:issues') {
        socket.join(room);
        return;
      }
      if (socket.admin) {
        if (socket.admin.role === 'super_admin') {
          socket.join(room);
          return;
        }
        const adminState = (socket.admin.state || '').trim().toLowerCase();
        if (room.toLowerCase() === `state:${adminState}` || room.toLowerCase().startsWith(`district:${adminState}:`)) {
          socket.join(room.toLowerCase());
        }
      }
    });

    socket.on('leave_room', (room) => {
      if (room && typeof room === 'string') {
        socket.leave(room);
      }
    });

    socket.on('sync_request', () => {
      socket.emit('sync_response', { status: 'connected', timestamp: new Date() });
    });

    socket.on('disconnect', () => {});
  });

  console.log('⚡ Socket.IO initialized for real-time dashboard & map events');
  return io;
};

export const getIO = () => {
  if (!io) {
    return {
      emit: () => {},
      to: () => ({ emit: () => {} }),
    };
  }
  return io;
};

/**
 * Broadcast generic event to all or specific room
 */
export const emitEvent = (event, payload, room = null) => {
  const socketInstance = getIO();
  if (room) {
    socketInstance.to(room).emit(event, payload);
  } else {
    socketInstance.emit(event, payload);
  }
};

/**
 * Jurisdiction-aware issue event emitter.
 * Sends sanitized public issue data to `public:issues` and full data to authorized admin rooms.
 */
export const emitIssueEvent = (event, issueDoc, extra = {}) => {
  const socketInstance = getIO();
  if (!issueDoc) return;

  const publicIssue = sanitizePublicIssue(issueDoc);
  const fullIssue = typeof issueDoc.toObject === 'function' ? issueDoc.toObject() : { ...issueDoc };

  const publicPayload = {
    ...extra,
    issueId: publicIssue._id,
    issueCode: publicIssue.issueCode,
    title: publicIssue.title,
    category: publicIssue.category,
    priority: publicIssue.priority,
    status: publicIssue.status,
    location: publicIssue.location,
    geoLocation: publicIssue.geoLocation,
    issue: publicIssue,
  };

  const adminPayload = {
    ...publicPayload,
    issue: fullIssue,
  };

  // Emit sanitized payload to public map viewers
  socketInstance.to('public:issues').emit(event, publicPayload);

  // Emit full payload to Super Admins
  socketInstance.to('national').emit(event, adminPayload);

  // Emit full payload to matching State & District Admin rooms
  const stateKey = (fullIssue.location?.state || '').trim().toLowerCase();
  const districtKey = (fullIssue.location?.district || '').trim().toLowerCase();
  if (stateKey) {
    socketInstance.to(`state:${stateKey}`).emit(event, adminPayload);
    if (districtKey) {
      socketInstance.to(`district:${stateKey}:${districtKey}`).emit(event, adminPayload);
    }
  }
};

export default { initSocket, getIO, emitEvent, emitIssueEvent, sanitizePublicIssue };
