import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import {
  Radio,
  Bell,
  CheckCircle,
  RefreshCw,
  ShieldAlert,
  FileText,
  MapPin,
  ThumbsUp,
  ExternalLink,
  Clock,
} from 'lucide-react';
import { useAdminSocket } from '../hooks/useAdminSocket';
import PriorityBadge from '../components/PriorityBadge';
import IssueStatusBadge from '../components/IssueStatusBadge';

function formatEventTitle(eventType, data) {
  if (eventType === 'issue:created') {
    return `New Issue Reported: ${data?.title || data?.issueCode || 'Civic Issue'}`;
  }
  if (eventType === 'issue:statusChanged' || eventType === 'issue:status-changed') {
    return `Issue ${data?.issueCode || ''} → ${data?.status || 'Updated'}`;
  }
  if (eventType === 'issue:assigned') {
    return `Issue ${data?.issueCode || ''} assigned to ${data?.officer || data?.department || 'Officer'}`;
  }
  if (eventType === 'issue:verified') {
    return `Issue ${data?.issueCode || ''} ${data?.isVerified ? 'verified' : 'rejected'}`;
  }
  if (eventType === 'issue:upvoted') {
    return `Issue ${data?.issueCode || ''} upvoted (${data?.upvoteCount ?? 0} total)`;
  }
  if (eventType === 'issue:commented') {
    return `New comment on ${data?.issueCode || 'Issue'}: ${data?.text || ''}`;
  }
  if (eventType === 'issue:escalated') {
    return `ESCALATED: Issue ${data?.issueCode || ''} (${data?.reason || 'SLA breach'})`;
  }
  if (eventType === 'issue:resolved') {
    return `RESOLVED: Issue ${data?.issueCode || data?.title || ''}`;
  }
  if (eventType === 'notification:new') {
    return `Announcement: ${data?.title || 'Notice'}`;
  }
  return data?.title || eventType;
}

export const AdminLiveMonitoringPage = () => {
  const [liveEvents, setLiveEvents] = useState([]);
  const [liveIssues, setLiveIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all'); // all | new | updates | escalations | resolved

  const fetchInitialData = useCallback(async () => {
    setLoading(true);
    try {
      const [actRes, issRes] = await Promise.all([
        axios.get('/api/admin/dashboard/recent-activity'),
        axios.get('/api/admin/issues?limit=15&sortBy=-updatedAt'),
      ]);

      if (actRes.data?.activities) {
        const baseline = actRes.data.activities.map((a) => ({
          id: a.id,
          type: a.action,
          title: a.title,
          actor: a.actor,
          issueCode: a.targetId,
          timestamp: new Date(a.timestamp),
        }));
        setLiveEvents(baseline);
      }

      if (issRes.data?.issues) {
        setLiveIssues(issRes.data.issues);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInitialData();
  }, [fetchInitialData]);

  const { connected } = useAdminSocket((eventType, data) => {
    // Skip internal/duplicate events
    if (eventType === 'dashboard:stats-updated' || eventType === 'issue:status-changed') {
      return;
    }

    const newEntry = {
      id: `${Date.now()}-${Math.random()}`,
      type: eventType,
      title: formatEventTitle(eventType, data),
      actor: data?.actor || data?.verifier || 'System',
      issueCode: data?.issueCode,
      timestamp: new Date(),
      isLive: true,
    };

    setLiveEvents((prev) => [newEntry, ...prev.slice(0, 49)]);

    // Update live issues list immediately
    if (eventType === 'issue:created' && data?.issue) {
      setLiveIssues((prev) => {
        if (prev.some((i) => i._id === data.issue._id)) return prev;
        return [data.issue, ...prev.slice(0, 14)];
      });
    } else if (data?.issue) {
      setLiveIssues((prev) => {
        const exists = prev.some((i) => i._id === data.issue._id);
        if (!exists) return [data.issue, ...prev.slice(0, 14)];
        return prev.map((i) => (i._id === data.issue._id ? { ...i, ...data.issue } : i));
      });
    } else if (eventType === 'issue:upvoted' && data?.issueId) {
      setLiveIssues((prev) =>
        prev.map((i) => (i._id === data.issueId ? { ...i, upvoteCount: data.upvoteCount } : i))
      );
    } else {
      fetchInitialData();
    }
  });

  const filteredEvents = liveEvents.filter((evt) => {
    const t = (evt.type || '').toLowerCase();
    if (activeTab === 'new') return t.includes('created') || t.includes('report');
    if (activeTab === 'updates') return t.includes('status') || t.includes('assign') || t.includes('updated') || t.includes('verif');
    if (activeTab === 'escalations') return t.includes('escalat');
    if (activeTab === 'resolved') return t.includes('resolv');
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`}></span>
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#102544] tracking-tight">
              Live Real-Time Issue Monitoring
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">
            Active WebSocket stream listening to citizen reports, status changes, assignments, and escalations.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold shadow-2xs ${connected ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-700'}`}>
            <Radio className={`w-4 h-4 ${connected ? 'text-emerald-600 animate-pulse' : 'text-amber-600'}`} />
            <span>{connected ? 'Socket Connected (Live)' : 'Reconnecting...'}</span>
          </div>

          <button
            onClick={fetchInitialData}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-[#102544] text-xs font-semibold flex items-center gap-1.5 shadow-2xs cursor-pointer"
            title="Sync with database"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* Main Two-Column Live Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Live Issues Feed (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-6 border border-slate-100 shadow-sm flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#07845F]" />
              <h3 className="font-extrabold text-sm text-[#102544]">Live Issues Feed ({liveIssues.length})</h3>
            </div>
            <Link to="/admin/issues" className="text-xs font-bold text-[#07845F] hover:underline flex items-center gap-1">
              <span>Manage All</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>

          <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
            {liveIssues.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">No issues found.</div>
            ) : (
              liveIssues.map((iss) => (
                <div
                  key={iss._id}
                  className="p-3.5 rounded-2xl border border-slate-100 hover:border-[#07845F]/40 bg-slate-50/50 hover:bg-white transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5 mb-1">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-[#102544] text-white">
                        {iss.issueCode || `CT-${iss._id.slice(-5)}`}
                      </span>
                      <IssueStatusBadge status={iss.status} />
                      <PriorityBadge priority={iss.priority} />
                    </div>
                    <h4 className="font-bold text-xs sm:text-sm text-[#102544] truncate">{iss.title}</h4>
                    <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 text-[#07845F] shrink-0" />
                      <span className="truncate">{iss.location?.address || `${iss.location?.ward || ''}, ${iss.location?.city || ''}`}</span>
                    </p>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 text-[11px]">
                    <span className="flex items-center gap-1 font-bold text-slate-600">
                      <ThumbsUp className="w-3 h-3 text-slate-400" />
                      {iss.upvoteCount || 0}
                    </span>
                    <span className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(iss.updatedAt || iss.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Live Event Stream (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-3xl p-5 sm:p-6 border border-slate-100 shadow-sm flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#102544]">
              <span>Incoming Broadcast Stream</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono text-[11px]">
                {filteredEvents.length}
              </span>
            </div>
            <span className="text-[10px] text-emerald-600 font-semibold">Zero-refresh stream</span>
          </div>

          {/* Event Filter Tabs */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {[
              { id: 'all', label: 'All' },
              { id: 'new', label: 'New' },
              { id: 'updates', label: 'Updates' },
              { id: 'escalations', label: 'Escalations' },
              { id: 'resolved', label: 'Resolved' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                  activeTab === tab.id ? 'bg-[#102544] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
            {filteredEvents.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                <Radio className="w-8 h-8 mx-auto mb-2 text-slate-300 animate-pulse" />
                <p className="text-xs font-medium">Monitoring active. Waiting for civic events...</p>
              </div>
            ) : (
              filteredEvents.map((evt) => {
                const lower = (evt.type || '').toLowerCase();
                const isAlert = lower.includes('escalat') || lower.includes('critical');
                const isResolved = lower.includes('resolv');

                return (
                  <div
                    key={evt.id}
                    className={`p-3 rounded-2xl border transition-all flex items-start gap-3 ${
                      isAlert
                        ? 'bg-red-50/70 border-red-200 text-red-900'
                        : isResolved
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-slate-50/60 border-slate-100 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        isAlert
                          ? 'bg-red-600 text-white'
                          : isResolved
                          ? 'bg-[#07845F] text-white'
                          : 'bg-white text-slate-700 border border-slate-200 shadow-2xs'
                      }`}
                    >
                      {isAlert && <ShieldAlert className="w-4 h-4" />}
                      {isResolved && <CheckCircle className="w-4 h-4" />}
                      {!isAlert && !isResolved && <Bell className="w-4 h-4 text-blue-600" />}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-bold text-xs tracking-tight line-clamp-2">
                          {evt.title}
                        </h4>
                        <span className="text-[10px] text-slate-500 font-mono shrink-0">
                          {new Date(evt.timestamp).toLocaleTimeString()}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {evt.actor ? `By ${evt.actor}` : 'System broadcast'}
                        {evt.issueCode && ` • ${evt.issueCode}`}
                        {evt.isLive && (
                          <span className="ml-1.5 px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 font-bold text-[9px]">
                            LIVE
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminLiveMonitoringPage;
