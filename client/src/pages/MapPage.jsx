import { useEffect, useState, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import Navbar from '../components/Navbar';
import { MapPin, Search, List, Map as MapIcon, Calendar, RefreshCw, ThumbsUp, ExternalLink } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const STATUS_COLORS = {
  Reported: '#E95532',
  Pending: '#E95532',
  'Under Review': '#2563EB',
  Assigned: '#6366F1',
  Scheduled: '#06B6D4',
  'In Progress': '#f59e0b',
  Resolved: '#07845F',
  Rejected: '#dc2626',
  Closed: '#64748b',
};

const CATEGORIES = ['All', 'Potholes', 'Garbage', 'Streetlights', 'Drainage', 'Water Supply', 'Encroachments', 'Other'];
const STATUSES = ['All', 'Reported', 'Pending', 'Under Review', 'Assigned', 'In Progress', 'Resolved'];

function createColorIcon(color) {
  return L.divIcon({
    className: 'custom-citizen-pin',
    html: `<div style="width:26px;height:26px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35)"></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function getLatLng(issue) {
  const geo = issue?.geoLocation?.coordinates;
  if (Array.isArray(geo) && geo.length === 2 && Number.isFinite(geo[0]) && Number.isFinite(geo[1])) {
    return [geo[1], geo[0]]; // GeoJSON is [lng, lat] -> Leaflet [lat, lng]
  }
  const lat = Number(issue?.location?.coordinates?.lat);
  const lng = Number(issue?.location?.coordinates?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return [lat, lng];
  }
  return [28.6139, 77.2090];
}

export default function MapPage() {
  const { isLoggedIn, user } = useAuth();
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);

  // Filters & view state
  const [scope, setScope] = useState('all'); // 'all' | 'mine'
  const [viewMode, setViewMode] = useState('map'); // 'map' | 'list'
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [activeStatus, setActiveStatus] = useState('All');
  const [dateFilter, setDateFilter] = useState('');

  const fetchMapIssues = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ scope });
      if (activeCategory !== 'All') params.append('category', activeCategory);
      if (activeStatus !== 'All') params.append('status', activeStatus);
      if (searchQuery.trim()) params.append('q', searchQuery.trim());
      if (dateFilter) params.append('startDate', dateFilter);

      const { data } = await api.get(`/issues/map?${params.toString()}`);
      if (data?.success && Array.isArray(data.issues)) {
        setIssues(data.issues);
      }
    } catch (err) {
      if (err?.response?.status === 401 && scope === 'mine') {
        toast.error('Please login to filter your reported issues.');
        setScope('all');
      } else {
        toast.error('Could not load live map issues.');
      }
    } finally {
      setLoading(false);
    }
  }, [scope, activeCategory, activeStatus, searchQuery, dateFilter]);

  useEffect(() => {
    fetchMapIssues();
  }, [fetchMapIssues]);

  // Real-time Socket.IO connection for Citizen Live Map
  useEffect(() => {
    const socketUrl =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
        ? 'http://localhost:5000'
        : window.location.origin;

    const token = localStorage.getItem('ct_token');
    const socket = io(socketUrl, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      auth: token ? { token, role: 'citizen' } : {},
    });

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    const handleNewIssue = (payload) => {
      const incoming = payload?.issue;
      if (!incoming) {
        fetchMapIssues();
        return;
      }
      if (scope === 'mine' && user?._id && incoming.reportedBy !== user._id) return;
      toast(`New issue reported: ${incoming.title}`, { icon: '📍' });
      setIssues((prev) => {
        if (prev.some((i) => i._id === incoming._id)) return prev;
        return [incoming, ...prev];
      });
    };

    const handleUpdatedIssue = (payload) => {
      const updated = payload?.issue;
      if (!updated) {
        fetchMapIssues();
        return;
      }
      setIssues((prev) => {
        const exists = prev.some((i) => i._id === updated._id);
        if (!exists) return prev;
        return prev.map((i) => (i._id === updated._id ? { ...i, ...updated } : i));
      });
    };

    socket.on('issue:created', handleNewIssue);
    socket.on('issue:updated', handleUpdatedIssue);
    socket.on('issue:statusChanged', handleUpdatedIssue);
    socket.on('issue:assigned', handleUpdatedIssue);
    socket.on('issue:resolved', handleUpdatedIssue);

    return () => {
      socket.disconnect();
    };
  }, [scope, user?._id, fetchMapIssues]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7FA]">
      <Navbar />

      {/* Top Control Bar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#07845F] flex items-center justify-center">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-base sm:text-lg text-[#102544]">Live Issue Map</h1>
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                  <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                  {connected ? 'Live' : 'Connecting'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Showing {issues.length} civic issue{issues.length !== 1 ? 's' : ''} from MongoDB
              </p>
            </div>
          </div>

          {/* Scope & View Toggles */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${scope === 'all' ? 'bg-white text-[#102544] shadow-xs' : 'text-slate-600'}`}
              >
                All Public Issues
              </button>
              {isLoggedIn && (
                <button
                  type="button"
                  onClick={() => setScope('mine')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${scope === 'mine' ? 'bg-[#07845F] text-white shadow-xs' : 'text-slate-600'}`}
                >
                  My Reported Issues
                </button>
              )}
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${viewMode === 'map' ? 'bg-white text-[#102544] shadow-xs' : 'text-slate-600'}`}
              >
                <MapIcon className="w-3.5 h-3.5" /> Map
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${viewMode === 'list' ? 'bg-white text-[#102544] shadow-xs' : 'text-slate-600'}`}
              >
                <List className="w-3.5 h-3.5" /> List
              </button>
            </div>

            <button
              type="button"
              onClick={fetchMapIssues}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              title="Refresh map"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <Link
              to="/report-issue"
              className="px-3.5 py-2 rounded-xl bg-[#E95532] hover:bg-[#d94a28] text-white text-xs font-bold shadow-xs"
            >
              + Report Issue
            </Link>
          </div>
        </div>

        {/* Filters Row */}
        <div className="max-w-[1600px] mx-auto mt-3 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search location, ward, title, ID..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#07845F]"
            />
          </div>

          <select
            value={activeCategory}
            onChange={(e) => setActiveCategory(e.target.value)}
            className="text-xs font-semibold px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
            ))}
          </select>

          <select
            value={activeStatus}
            onChange={(e) => setActiveStatus(e.target.value)}
            className="text-xs font-semibold px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s === 'All' ? 'All Statuses' : s}</option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="text-xs bg-transparent text-slate-700 focus:outline-none"
            />
            {dateFilter && (
              <button type="button" onClick={() => setDateFilter('')} className="text-[10px] text-rose-600 font-bold ml-1 cursor-pointer">
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content: Map + Sidebar or Full List */}
      <main className="flex-1 flex flex-col lg:flex-row max-w-[1600px] w-full mx-auto p-4 gap-4">
        {viewMode === 'map' ? (
          <>
            {/* Left Issue Feed */}
            <div className="w-full lg:w-80 xl:w-96 bg-white rounded-2xl border border-slate-200 p-4 flex flex-col max-h-[calc(100vh-13rem)] overflow-y-auto shrink-0">
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                <h2 className="font-bold text-sm text-[#102544]">Reported Issues ({issues.length})</h2>
                <div className="flex items-center gap-2 text-[10px] font-semibold text-slate-500">
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#E95532]"></span>Pending</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#f59e0b]"></span>Progress</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#07845F]"></span>Resolved</span>
                </div>
              </div>

              {loading ? (
                <div className="py-12 text-center text-xs text-slate-400">Loading live issues...</div>
              ) : issues.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">No issues match your filters.</div>
              ) : (
                <div className="space-y-3">
                  {issues.map((issue) => {
                    const statusColor = STATUS_COLORS[issue.status] || '#64748b';
                    return (
                      <Link
                        key={issue._id}
                        to={`/issues/${issue._id}`}
                        className="block p-3 rounded-xl border border-slate-100 hover:border-[#07845F] bg-slate-50/50 hover:bg-white transition-all"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-mono text-[10px] font-bold text-slate-400">
                            {issue.issueCode || `#${issue._id.slice(-5)}`}
                          </span>
                          <span
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                            style={{ background: `${statusColor}18`, color: statusColor }}
                          >
                            {issue.status}
                          </span>
                        </div>
                        <h3 className="font-bold text-xs text-[#102544] line-clamp-1">{issue.title}</h3>
                        <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1 line-clamp-1">
                          <MapPin className="w-3 h-3 shrink-0 text-[#07845F]" />
                          <span>{issue.location?.address || `${issue.location?.ward || ''}, ${issue.location?.city || ''}`}</span>
                        </p>
                        <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                          <span>{issue.category}</span>
                          <span className="flex items-center gap-1 font-semibold text-slate-600">
                            <ThumbsUp className="w-3 h-3" /> {issue.upvoteCount || 0}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Interactive Leaflet Map */}
            <div className="flex-1 min-h-[450px] h-[calc(100vh-13rem)] bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs relative">
              <MapContainer center={[23.5937, 78.9629]} zoom={5} style={{ width: '100%', height: '100%' }} scrollWheelZoom>
                <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                {issues.map((issue) => {
                  const [lat, lng] = getLatLng(issue);
                  const markerColor = STATUS_COLORS[issue.status] || '#E95532';
                  return (
                    <Marker key={issue._id} position={[lat, lng]} icon={createColorIcon(markerColor)}>
                      <Popup>
                        <div className="p-1 max-w-[230px] font-sans">
                          {issue.images?.[0] && (
                            <img src={issue.images[0]} alt={issue.title} className="w-full h-24 object-cover rounded-lg mb-2" />
                          )}
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-mono text-[10px] font-bold text-slate-400">
                              {issue.issueCode || `#${issue._id.slice(-5)}`}
                            </span>
                            <span
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                              style={{ background: `${markerColor}18`, color: markerColor }}
                            >
                              {issue.status}
                            </span>
                          </div>
                          <h4 className="font-bold text-xs text-[#102544] leading-snug">{issue.title}</h4>
                          <p className="text-[11px] font-semibold text-[#07845F] mt-0.5">{issue.category}</p>
                          {issue.description && (
                            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{issue.description}</p>
                          )}
                          <p className="text-[10px] text-slate-500 mt-1">
                            📍 {issue.location?.address || `${issue.location?.ward || ''}, ${issue.location?.city || ''}`}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            Reported: {new Date(issue.createdAt).toLocaleDateString()}
                          </p>
                          <div className="mt-2 pt-2 border-t border-slate-100">
                            <Link
                              to={`/issues/${issue._id}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#07845F] hover:underline"
                            >
                              <span>View Issue Details</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                          </div>
                        </div>
                      </Popup>
                    </Marker>
                  );
                })}
              </MapContainer>
            </div>
          </>
        ) : (
          /* List View */
          <div className="w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {issues.map((issue) => {
              const statusColor = STATUS_COLORS[issue.status] || '#64748b';
              return (
                <Link
                  key={issue._id}
                  to={`/issues/${issue._id}`}
                  className="bg-white rounded-2xl border border-slate-200 p-4 hover:border-[#07845F] transition-all flex flex-col justify-between shadow-2xs"
                >
                  <div>
                    {issue.images?.[0] && (
                      <img src={issue.images[0]} alt={issue.title} className="w-full h-36 object-cover rounded-xl mb-3" />
                    )}
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-mono text-xs font-bold text-slate-400">{issue.issueCode || `#${issue._id.slice(-5)}`}</span>
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full" style={{ background: `${statusColor}18`, color: statusColor }}>
                        {issue.status}
                      </span>
                    </div>
                    <h3 className="font-extrabold text-sm text-[#102544]">{issue.title}</h3>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{issue.description}</p>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span className="truncate max-w-[70%]">📍 {issue.location?.address}</span>
                    <span className="font-bold text-[#07845F]">Details →</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
