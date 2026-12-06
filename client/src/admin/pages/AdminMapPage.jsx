import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import toast from 'react-hot-toast';
import { MapPin, Search, Calendar, ExternalLink, RefreshCw, Phone, User, Clock, CheckCircle2, AlertTriangle, FileText, Camera, Upload, X } from 'lucide-react';
import PriorityBadge from '../components/PriorityBadge';
import IssueStatusBadge from '../components/IssueStatusBadge';
import { useAdminSocket } from '../hooks/useAdminSocket';
import { useAdminAuth } from '../context/AdminAuthContext';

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

const createCustomMarker = (color) => {
  return L.divIcon({
    className: 'custom-map-pin',
    html: `<div style="background-color: ${color}; width: 26px; height: 26px; border-radius: 50%; border: 3px solid white; box-shadow: 0 3px 8px rgba(0,0,0,0.35);"></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
};

function getLatLng(iss) {
  const geo = iss?.geoLocation?.coordinates;
  if (Array.isArray(geo) && geo.length === 2 && Number.isFinite(geo[0]) && Number.isFinite(geo[1])) {
    return [geo[1], geo[0]]; // GeoJSON [lng, lat] -> Leaflet [lat, lng]
  }
  const lat = Number(iss?.location?.coordinates?.lat);
  const lng = Number(iss?.location?.coordinates?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return [lat, lng];
  }
  return [28.6139, 77.2090];
}

export const AdminMapPage = () => {
  const { admin } = useAdminAuth();
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [resolveModalIssue, setResolveModalIssue] = useState(null);
  const [resolveFeedback, setResolveFeedback] = useState('');
  const [resolveImages, setResolveImages] = useState([]);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('All');
  const [districtFilter, setDistrictFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('');

  const fetchMapIssues = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (stateFilter !== 'All') params.append('state', stateFilter);
      if (districtFilter.trim()) params.append('district', districtFilter.trim());
      if (categoryFilter !== 'All') params.append('category', categoryFilter);
      if (statusFilter !== 'All') params.append('status', statusFilter);
      if (searchQuery.trim()) params.append('q', searchQuery.trim());
      if (dateFilter) params.append('startDate', dateFilter);

      const res = await axios.get(`/api/admin/dashboard/map-issues?${params.toString()}`);
      if (res.data?.success) {
        setIssues(res.data.issues);
      }
    } catch (err) {
      console.error('Map fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [stateFilter, districtFilter, categoryFilter, statusFilter, searchQuery, dateFilter]);

  useEffect(() => {
    fetchMapIssues();
  }, [fetchMapIssues]);

  const { connected } = useAdminSocket((eventType, payload) => {
    if (eventType === 'issue:created' && payload?.issue) {
      setIssues((prev) => {
        if (prev.some((i) => i._id === payload.issue._id)) return prev;
        return [payload.issue, ...prev];
      });
    } else if (eventType.startsWith('issue:')) {
      if (payload?.issue) {
        setIssues((prev) => prev.map((i) => (i._id === payload.issue._id ? { ...i, ...payload.issue } : i)));
      } else {
        fetchMapIssues();
      }
    }
  });

  const handleQuickStatusUpdate = async (issue, newStatus) => {
    if (newStatus === 'Resolved') {
      setResolveModalIssue(issue);
      setResolveFeedback('');
      setResolveImages([]);
      return;
    }

    setUpdatingId(issue._id);
    try {
      const res = await axios.patch(`/api/admin/issues/${issue._id}/status`, {
        status: newStatus,
        note: `Status updated to ${newStatus} from Live Issue Map`,
      });
      if (res.data?.success) {
        toast.success(`Status updated to ${newStatus}`);
        setIssues((prev) => prev.map((i) => (i._id === issue._id ? { ...i, status: newStatus } : i)));
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  const submitResolveFromMap = async (e) => {
    e.preventDefault();
    if (!resolveModalIssue) return;
    setUpdatingId(resolveModalIssue._id);
    try {
      const fd = new FormData();
      fd.append('status', 'Resolved');
      fd.append('resolutionNotes', resolveFeedback);
      fd.append('note', resolveFeedback);
      resolveImages.forEach((img) => fd.append('afterImages', img.file));

      const res = await axios.patch(`/api/admin/issues/${resolveModalIssue._id}/status`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data?.success) {
        toast.success('Issue resolved with feedback & evidence!');
        setIssues((prev) => prev.map((i) => (i._id === resolveModalIssue._id ? { ...i, status: 'Resolved' } : i)));
        setResolveModalIssue(null);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to resolve issue');
    } finally {
      setUpdatingId(null);
    }
  };

  // Live summary counts
  const totalCount = issues.length;
  const pendingCount = issues.filter((i) => ['Pending', 'Reported'].includes(i.status)).length;
  const inProgressCount = issues.filter((i) => ['In Progress', 'Assigned', 'Scheduled', 'Under Review'].includes(i.status)).length;
  const resolvedCount = issues.filter((i) => i.status === 'Resolved').length;

  return (
    <div className="space-y-4 h-[calc(100vh-6rem)] flex flex-col">
      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <p className="text-lg font-black text-[#102544] leading-none">{totalCount}</p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">Total Map Issues</p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-orange-50 text-[#E95532] flex items-center justify-center">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <p className="text-lg font-black text-[#102544] leading-none">{pendingCount}</p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">Pending / Reported</p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <p className="text-lg font-black text-[#102544] leading-none">{inProgressCount}</p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">In Progress / Assigned</p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-xs flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#07845F] flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div>
            <p className="text-lg font-black text-[#102544] leading-none">{resolvedCount}</p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">Resolved Issues</p>
          </div>
        </div>
      </div>

      {/* Header & Filter Controls */}
      <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-[#07845F] flex items-center justify-center">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-extrabold text-base text-[#102544]">Live Issue Map</h2>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                  {connected ? 'Live Updates' : 'Connecting'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                Jurisdiction: <strong>{admin?.role === 'super_admin' ? 'All India (National)' : `${admin?.district || ''} ${admin?.state || ''}`}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchMapIssues}
            className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Filters Row */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, ID, address, ward, city..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#07845F]"
            />
          </div>

          {admin?.role === 'super_admin' && (
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
            >
              <option value="All">All States / UTs</option>
              <option value="Delhi">Delhi</option>
              <option value="Punjab">Punjab</option>
              <option value="Maharashtra">Maharashtra</option>
              <option value="Karnataka">Karnataka</option>
            </select>
          )}

          <input
            type="text"
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
            placeholder="District filter..."
            className="w-32 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"
          />

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
          >
            <option value="All">All Categories</option>
            <option value="Potholes">Potholes & Roads</option>
            <option value="Garbage">Garbage</option>
            <option value="Streetlights">Streetlights</option>
            <option value="Water Supply">Water Supply</option>
            <option value="Drainage">Drainage</option>
            <option value="Encroachments">Encroachments</option>
            <option value="Other">Other</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold"
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Reported">Reported</option>
            <option value="Under Review">Under Review</option>
            <option value="Assigned">Assigned</option>
            <option value="In Progress">In Progress</option>
            <option value="Resolved">Resolved</option>
            <option value="Rejected">Rejected</option>
          </select>

          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="bg-transparent text-slate-700 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Full-bleed Interactive Leaflet Map */}
      <div className="flex-1 min-h-[380px] bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm relative z-0">
        <MapContainer
          center={[23.5937, 78.9629]}
          zoom={5}
          style={{ height: '100%', width: '100%' }}
          scrollWheelZoom={true}
        >
          <TileLayer
            attribution='&copy; <a href="https://osm.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          {issues.map((iss) => {
            const [lat, lng] = getLatLng(iss);
            const color = STATUS_COLORS[iss.status] || '#E95532';
            const citizenName = iss.reportedBy?.name || iss.reporterName || 'Citizen';
            const citizenPhone = iss.reportedBy?.phone || iss.reporterPhone;

            return (
              <Marker key={iss._id} position={[lat, lng]} icon={createCustomMarker(color)}>
                <Popup className="custom-popup">
                  <div className="p-1 w-[250px] space-y-2">
                    {iss.images?.[0] && (
                      <img
                        src={iss.images[0]}
                        alt={iss.title}
                        className="w-full h-24 object-cover rounded-xl"
                      />
                    )}
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] font-bold text-slate-400">
                        {iss.issueCode || `CT-${iss._id.slice(-5)}`}
                      </span>
                      <PriorityBadge priority={iss.priority} />
                    </div>

                    <div>
                      <h4 className="font-bold text-xs text-[#102544] leading-snug">{iss.title}</h4>
                      <p className="text-[10px] font-semibold text-[#07845F]">{iss.category}</p>
                      {iss.description && (
                        <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{iss.description}</p>
                      )}
                    </div>

                    <p className="text-[10px] text-slate-500">
                      📍 {iss.location?.address || `${iss.location?.ward || ''}, ${iss.location?.city || ''}`}
                    </p>

                    {/* Citizen details (authorized admins only) */}
                    <div className="p-2 rounded-lg bg-slate-50 border border-slate-100 text-[10px] space-y-0.5">
                      <div className="flex items-center gap-1 text-slate-700 font-semibold">
                        <User className="w-3 h-3 text-slate-400" />
                        <span>Reported by: {citizenName}</span>
                      </div>
                      {citizenPhone && (
                        <div className="flex items-center gap-1 text-slate-500">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{citizenPhone}</span>
                        </div>
                      )}
                      {iss.assignedOfficerName && (
                        <div className="text-slate-500">Officer: <strong>{iss.assignedOfficerName}</strong></div>
                      )}
                    </div>

                    {/* Status & Quick Update */}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <IssueStatusBadge status={iss.status} />
                      <select
                        disabled={updatingId === iss._id}
                        value={iss.status}
                        onChange={(e) => handleQuickStatusUpdate(iss, e.target.value)}
                        className="text-[10px] font-bold px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[#102544]"
                      >
                        <option value="Pending">Pending</option>
                        <option value="Under Review">Under Review</option>
                        <option value="Assigned">Assigned</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Resolved">Resolved</option>
                        <option value="Rejected">Rejected</option>
                      </select>
                    </div>

                    <Link
                      to={`/admin/issues?q=${encodeURIComponent(iss.issueCode || iss.title)}`}
                      className="w-full py-1.5 px-3 rounded-lg bg-[#102544] hover:bg-[#07845F] text-white text-[11px] font-bold flex items-center justify-center gap-1 transition-colors"
                    >
                      <span>Open Issue Management</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>

      {/* Resolve Issue Modal with Feedback & After-Repair Images */}
      {resolveModalIssue && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <h3 className="font-extrabold text-base text-[#102544]">Resolve Issue & Submit Evidence</h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {resolveModalIssue.issueCode || `#${resolveModalIssue._id.slice(-5)}`} — {resolveModalIssue.title}
                </p>
              </div>
              <button onClick={() => setResolveModalIssue(null)} className="p-1 text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={submitResolveFromMap} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Resolution Feedback *</label>
                <textarea
                  rows="3"
                  required
                  value={resolveFeedback}
                  onChange={(e) => setResolveFeedback(e.target.value)}
                  placeholder="Describe the repair work completed for the citizen..."
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#07845F]"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#07845F]" />
                  <span>Upload After-Repair Photo(s) (Optional, max 5)</span>
                </label>
                {resolveImages.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-2">
                    {resolveImages.map((img, idx) => (
                      <div key={idx} className="relative w-14 h-14">
                        <img src={img.url} alt="" className="w-full h-full object-cover rounded-lg border border-slate-200" />
                        <button
                          type="button"
                          onClick={() => setResolveImages((prev) => prev.filter((_, j) => j !== idx))}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <label className="flex items-center justify-center gap-2 p-3 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-[#07845F] font-semibold cursor-pointer hover:bg-emerald-50 transition-colors">
                  <Upload className="w-4 h-4" />
                  <span>Choose Resolution Images</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []).map((file) => ({ file, url: URL.createObjectURL(file) }));
                      setResolveImages((prev) => [...prev, ...files].slice(0, 5));
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResolveModalIssue(null)}
                  className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingId === resolveModalIssue._id}
                  className="px-4 py-2 bg-[#07845F] text-white rounded-xl font-bold hover:bg-[#066f50]"
                >
                  {updatingId === resolveModalIssue._id ? 'Saving...' : 'Confirm Resolution'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminMapPage;
