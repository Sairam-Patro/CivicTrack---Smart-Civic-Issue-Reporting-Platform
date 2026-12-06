import { useEffect, useState, useRef } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import { useAdminAuth } from '../context/AdminAuthContext';

let socketInstance = null;
let isSocketConnected = false;
const subscribers = new Set();
const connectionListeners = new Set();

const notifySubscribers = (eventType, data) => {
  subscribers.forEach((cb) => {
    try {
      cb(eventType, data);
    } catch (err) {
      console.error('Socket subscriber error:', err);
    }
  });
};

const notifyConnection = (status) => {
  isSocketConnected = status;
  connectionListeners.forEach((cb) => cb(status));
};

export const useAdminSocket = (onEventReceived = null) => {
  const { admin, token } = useAdminAuth();
  const [connected, setConnected] = useState(isSocketConnected);
  const [latestEvent, setLatestEvent] = useState(null);
  const callbackRef = useRef(onEventReceived);

  useEffect(() => {
    callbackRef.current = onEventReceived;
  }, [onEventReceived]);

  // Register this hook consumer's event & connection listeners
  useEffect(() => {
    const handleEvent = (eventType, data) => {
      setLatestEvent({ type: eventType, data, time: new Date() });
      if (callbackRef.current) {
        callbackRef.current(eventType, data);
      }
    };

    const handleConn = (status) => setConnected(status);

    subscribers.add(handleEvent);
    connectionListeners.add(handleConn);
    setConnected(isSocketConnected);

    return () => {
      subscribers.delete(handleEvent);
      connectionListeners.delete(handleConn);
    };
  }, []);

  // Manage singleton Socket.IO connection
  useEffect(() => {
    if (!admin || !token) {
      if (socketInstance) {
        socketInstance.disconnect();
        socketInstance = null;
        notifyConnection(false);
      }
      return;
    }

    if (!socketInstance) {
      const socketUrl =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
          ? 'http://localhost:5000'
          : window.location.origin;

      socketInstance = io(socketUrl, {
        withCredentials: true,
        transports: ['websocket', 'polling'],
        auth: { token, role: 'admin' },
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
      });

      socketInstance.on('connect', () => {
        notifyConnection(true);
        if (admin.role === 'super_admin') {
          socketInstance.emit('join_room', 'national');
        } else if (admin.state) {
          socketInstance.emit('join_room', `state:${admin.state}`);
        }
      });

      socketInstance.on('disconnect', () => {
        notifyConnection(false);
      });

      socketInstance.on('issue:created', (data) => {
        toast(`New Issue ${data.issueCode || ''}: ${data.title}`, {
          icon: '🆕',
          style: { borderRadius: '10px', background: '#102544', color: '#fff' },
        });
        notifySubscribers('issue:created', data);
      });

      socketInstance.on('issue:updated', (data) => {
        notifySubscribers('issue:updated', data);
      });

      socketInstance.on('issue:status-changed', (data) => {
        toast(`Issue ${data.issueCode || ''} updated to ${data.status}`, {
          icon: '🔄',
          style: { borderRadius: '10px', background: '#102544', color: '#fff' },
        });
        notifySubscribers('issue:status-changed', data);
      });

      socketInstance.on('issue:statusChanged', (data) => {
        notifySubscribers('issue:statusChanged', data);
      });

      socketInstance.on('issue:assigned', (data) => {
        toast(`Issue ${data.issueCode || ''} assigned to ${data.officer || data.department}`, {
          icon: '📋',
          style: { borderRadius: '10px', background: '#102544', color: '#fff' },
        });
        notifySubscribers('issue:assigned', data);
      });

      socketInstance.on('issue:verified', (data) => {
        toast(`Issue ${data.issueCode || ''} ${data.isVerified ? 'verified' : 'rejected'}`, {
          icon: data.isVerified ? '✅' : '❌',
          style: { borderRadius: '10px', background: '#102544', color: '#fff' },
        });
        notifySubscribers('issue:verified', data);
      });

      socketInstance.on('issue:upvoted', (data) => {
        notifySubscribers('issue:upvoted', data);
      });

      socketInstance.on('issue:commented', (data) => {
        toast(`New comment on ${data.issueCode || 'Issue'}`, {
          icon: '💬',
          style: { borderRadius: '10px', background: '#102544', color: '#fff' },
        });
        notifySubscribers('issue:commented', data);
      });

      socketInstance.on('issue:escalated', (data) => {
        toast.error(`ALERT: Issue ${data.issueCode || ''} Escalated! (${data.reason})`, {
          duration: 5000,
        });
        notifySubscribers('issue:escalated', data);
      });

      socketInstance.on('issue:resolved', (data) => {
        toast.success(`Issue ${data.issueCode || ''} marked as RESOLVED!`, {
          duration: 4000,
        });
        notifySubscribers('issue:resolved', data);
      });

      socketInstance.on('notification:new', (data) => {
        toast(`Announcement: ${data.title}`, {
          icon: '📢',
          style: { borderRadius: '10px', background: '#07845F', color: '#fff' },
        });
        notifySubscribers('notification:new', data);
      });

      socketInstance.on('dashboard:stats-updated', (data) => {
        notifySubscribers('dashboard:stats-updated', data);
      });
    }
  }, [admin, token]);

  return { connected, latestEvent, socket: socketInstance };
};

export default useAdminSocket;
