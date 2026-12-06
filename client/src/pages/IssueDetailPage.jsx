import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  MapPin,
  ThumbsUp,
  MessageCircle,
  ArrowLeft,
  Calendar,
  User,
  Clock,
  CheckCircle2,
  Building2,
  ShieldCheck,
  Send,
} from 'lucide-react';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const PRIORITY_COLORS = { Critical: '#dc2626', High: '#E95532', Medium: '#f59e0b', Low: '#07845F' };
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

function getLatLng(issue) {
  const geo = issue?.geoLocation?.coordinates;
  if (Array.isArray(geo) && geo.length === 2 && Number.isFinite(geo[0]) && Number.isFinite(geo[1])) {
    return [geo[1], geo[0]];
  }
  const lat = Number(issue?.location?.coordinates?.lat);
  const lng = Number(issue?.location?.coordinates?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return [lat, lng];
  }
  return [28.6139, 77.2090];
}

export default function IssueDetailPage() {
  const { id } = useParams();
  const { isLoggedIn } = useAuth();

  const [issue, setIssue] = useState(null);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connected, setConnected] = useState(false);

  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [upvoting, setUpvoting] = useState(false);

  const fetchIssueAndComments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [issueRes, commentsRes] = await Promise.all([
        api.get(`/issues/${id}`),
        api.get(`/issues/${id}/comments`),
      ]);
      setIssue(issueRes.data);
      setComments(Array.isArray(commentsRes.data) ? commentsRes.data : []);
    } catch (err) {
      setError(err?.response?.data?.message || 'Issue not found or could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchIssueAndComments();
  }, [fetchIssueAndComments]);

  // Real-time Socket.IO subscription scoped to this specific issue ID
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

    const handleIssueUpdate = (payload) => {
      const targetId = payload?.issueId || payload?.issue?._id;
      if (String(targetId) !== String(id)) return;

      if (payload?.issue) {
        setIssue((prev) => ({ ...(prev || {}), ...payload.issue }));
      } else {
        fetchIssueAndComments();
      }
      if (payload?.status) {
        toast(`Status updated to ${payload.status}`, { icon: '🔄' });
      }
    };

    const handleUpvote = (payload) => {
      if (String(payload?.issueId) !== String(id)) return;
      setIssue((prev) => (prev ? { ...prev, upvoteCount: payload.upvoteCount } : prev));
    };

    const handleComment = (payload) => {
      if (String(payload?.issueId) !== String(id)) return;
      api.get(`/issues/${id}/comments`).then((res) => {
        if (Array.isArray(res.data)) setComments(res.data);
      }).catch(() => {});
      setIssue((prev) => (prev ? { ...prev, commentCount: payload.commentCount ?? (prev.commentCount || 0) + 1 } : prev));
    };

    socket.on('issue:updated', handleIssueUpdate);
    socket.on('issue:statusChanged', handleIssueUpdate);
    socket.on('issue:status-changed', handleIssueUpdate);
    socket.on('issue:assigned', handleIssueUpdate);
    socket.on('issue:verified', handleIssueUpdate);
    socket.on('issue:resolved', handleIssueUpdate);
    socket.on('issue:upvoted', handleUpvote);
    socket.on('issue:commented', handleComment);

    return () => {
      socket.disconnect();
    };
  }, [id, fetchIssueAndComments]);

  const handleUpvote = async () => {
    if (!isLoggedIn) {
      toast.error('Please login to upvote this issue.');
      return;
    }
    setUpvoting(true);
    try {
      const { data } = await api.post(`/issues/${id}/upvote`);
      setIssue((prev) => (prev ? { ...prev, upvoteCount: data.upvoteCount ?? prev.upvoteCount } : prev));
      toast.success(data.upvoted ? 'Upvoted!' : 'Upvote removed.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not upvote.');
    } finally {
      setUpvoting(false);
    }
  };

  const handlePostComment = async (e) => {
    e.preventDefault();
    if (!isLoggedIn) {
      toast.error('Please login to post a comment.');
      return;
    }
    if (!commentText.trim()) return;
    setPostingComment(true);
    try {
      const { data } = await api.post(`/issues/${id}/comments`, { text: commentText.trim() });
      setComments((prev) => [...prev, data]);
      setCommentText('');
      toast.success('Comment posted.');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not post comment.');
    } finally {
      setPostingComment(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-[#FCFAF5]">
        <Navbar />
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="text-center">
            <div className="w-9 h-9 border-4 border-[#07845F] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
            <p className="text-sm font-semibold text-slate-600">Loading issue details...</p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !issue) {
    return (
      <div className="min-h-screen flex flex-col bg-[#FCFAF5]">
        <Navbar />
        <main className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <h2 className="text-xl font-extrabold text-[#102544] mb-2">Issue Not Found</h2>
          <p className="text-sm text-slate-500 mb-4">{error || 'This issue could not be located.'}</p>
          <Link to="/issues" className="btn btn-primary">← Back to All Issues</Link>
        </main>
        <Footer />
      </div>
    );
  }

  const [lat, lng] = getLatLng(issue);
  const statusColor = STATUS_COLORS[issue.status] || '#E95532';
  const priorityColor = PRIORITY_COLORS[issue.priority] || '#f59e0b';
  const reporterDisplay = issue.reportedBy?.name || issue.reporterName || 'Citizen';
  const locationDisplay = [issue.location?.address, issue.location?.ward, issue.location?.city, issue.location?.state]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="min-h-screen flex flex-col bg-[#FCFAF5]">
      <Navbar />
      <main className="flex-1 py-8 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Top Navigation & Live Indicator */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <Link to="/issues" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#102544]">
              <ArrowLeft className="w-4 h-4" /> Back to Issues
            </Link>

            <div className="flex items-center gap-2">
              <Link to="/map" className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#102544] hover:border-[#07845F]">
                View on Live Map
              </Link>
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${connected ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'}`}>
                <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                {connected ? 'Live Updates On' : 'Connecting'}
              </span>
            </div>
          </div>

          {/* Main Issue Card */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 space-y-5">
            <div className="flex items-center flex-wrap gap-2">
              {issue.issueCode && (
                <span className="font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-[#102544] text-white">
                  {issue.issueCode}
                </span>
              )}
              <span className="text-xs font-bold px-3 py-1 rounded-full" style={{ background: `${priorityColor}18`, color: priorityColor }}>
                {issue.priority} Priority
              </span>
              <span className="text-xs font-bold px-3 py-1 rounded-full" style={{ background: `${statusColor}18`, color: statusColor }}>
                {issue.status}
              </span>
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-700">
                {issue.category}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-[#102544] leading-tight">{issue.title}</h1>

            <div className="flex flex-wrap gap-4 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#07845F]" />
                {locationDisplay || 'Location recorded'}
              </span>
              <span className="flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-slate-400" />
                {new Date(issue.createdAt).toLocaleString()}
              </span>
              <span className="flex items-center gap-1.5">
                <User className="w-4 h-4 text-slate-400" />
                Reported by {reporterDisplay}
              </span>
              {(issue.assignedDepartment?.name || issue.assignedDepartmentName) && (
                <span className="flex items-center gap-1.5 text-indigo-700 font-semibold">
                  <Building2 className="w-4 h-4" />
                  {issue.assignedDepartment?.name || issue.assignedDepartmentName}
                </span>
              )}
            </div>

            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{issue.description}</p>

            {/* Reported Photos */}
            {issue.images?.length > 0 && (
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Reported Photos</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {issue.images.map((src, i) => (
                    <img key={i} src={src} alt={issue.title} className="w-full h-56 object-cover rounded-2xl border border-slate-200" />
                  ))}
                </div>
              </div>
            )}

            {/* Admin Resolution Feedback & After-Repair Photos */}
            {(issue.status === 'Resolved' || issue.resolutionNotes || issue.afterImages?.length > 0) && (
              <div className="p-5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                <div className="flex items-center gap-2 text-emerald-800 font-extrabold text-sm">
                  <ShieldCheck className="w-5 h-5 text-[#07845F]" />
                  <span>Official Resolution & Feedback</span>
                </div>
                {issue.resolutionNotes && (
                  <p className="text-sm text-emerald-900 font-medium">{issue.resolutionNotes}</p>
                )}
                {issue.afterImages?.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {issue.afterImages.map((src, i) => (
                      <img key={i} src={src} alt="After resolution" className="w-full h-48 object-cover rounded-xl border border-emerald-200" />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Upvote Action */}
            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                disabled={upvoting}
                onClick={handleUpvote}
                className="btn btn-green cursor-pointer"
              >
                <ThumbsUp className="w-4 h-4" />
                <span>Upvote ({issue.upvoteCount || 0})</span>
              </button>
            </div>
          </div>

          {/* Location Map & Status Timeline */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100">
              <h3 className="font-bold text-sm text-[#102544] mb-3 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#07845F]" /> Exact Issue Location
              </h3>
              <div className="h-56 rounded-2xl overflow-hidden border border-slate-200">
                <MapContainer center={[lat, lng]} zoom={14} style={{ width: '100%', height: '100%' }} scrollWheelZoom={false}>
                  <TileLayer attribution="&copy; OpenStreetMap" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                  <Marker position={[lat, lng]}>
                    <Popup>{issue.title}</Popup>
                  </Marker>
                </MapContainer>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-5 shadow-sm border border-slate-100">
              <h3 className="font-bold text-sm text-[#102544] mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#07845F]" /> Status Timeline
              </h3>
              {issue.timeline?.length > 0 ? (
                <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                  {[...issue.timeline].reverse().map((step, i) => (
                    <div key={i} className="flex items-start gap-2.5 text-xs">
                      <CheckCircle2 className="w-4 h-4 text-[#07845F] shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-[#102544]">{step.action}</p>
                        {step.note && <p className="text-slate-500">{step.note}</p>}
                        <span className="text-[10px] text-slate-400">
                          {step.performedBy} • {new Date(step.timestamp).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">Reported on {new Date(issue.createdAt).toLocaleString()}</p>
              )}
            </div>
          </div>

          {/* Comments Section */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-100 space-y-5">
            <h3 className="font-extrabold text-base text-[#102544] flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-[#07845F]" /> Comments ({comments.length})
            </h3>

            <div className="space-y-3">
              {comments.length === 0 ? (
                <p className="text-xs text-slate-400">No comments yet. Be the first to comment.</p>
              ) : (
                comments.map((c) => (
                  <div key={c._id} className="bg-slate-50 rounded-2xl p-3.5 border border-slate-100">
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold text-xs text-[#102544]">
                        {c.author?.name || c.authorName || 'Citizen'}
                        {c.isOfficialResponse && (
                          <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px]">Official</span>
                        )}
                      </span>
                      <span className="text-[10px] text-slate-400">{new Date(c.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{c.text}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handlePostComment} className="space-y-3">
              <textarea
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder={isLoggedIn ? 'Add a comment...' : 'Login to post a comment...'}
                rows={3}
                className="w-full border border-slate-200 rounded-xl p-3 text-sm text-[#102544] focus:outline-none focus:border-[#07845F]"
              />
              <button
                type="submit"
                disabled={postingComment || !commentText.trim()}
                className="btn btn-primary cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{postingComment ? 'Posting...' : 'Post Comment'}</span>
              </button>
            </form>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
