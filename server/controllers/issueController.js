import Issue from '../models/Issue.js';
import Upvote from '../models/Upvote.js';
import Comment from '../models/Comment.js';
import { emitEvent, emitIssueEvent } from '../utils/socket.js';
import { recordAuditLog } from '../middleware/adminAuthMiddleware.js';

const isValidCoordinate = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180;

// GET /api/issues/map
export const getMapIssuesPublic = async (req, res) => {
  try {
    const { scope = 'all', category, status, priority, q, startDate, endDate, limit = 300 } = req.query;
    const filter = {};

    if (scope === 'mine') {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Login required to view your reported issues' });
      }
      filter.reportedBy = req.user._id;
    } else {
      // Exclude rejected/duplicate from public map unless user is viewing their own
      filter.status = { $nin: ['Rejected', 'Duplicate'] };
    }

    if (category && category !== 'All') filter.category = category;
    if (status && status !== 'All') filter.status = status;
    if (priority && priority !== 'All') filter.priority = priority;

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }

    if (q && q.trim()) {
      const regex = new RegExp(q.trim(), 'i');
      filter.$or = [
        { title: regex },
        { issueCode: regex },
        { 'location.address': regex },
        { 'location.ward': regex },
        { 'location.city': regex },
        { 'location.district': regex },
        { 'location.state': regex },
      ];
    }

    const issues = await Issue.find(filter)
      .select('issueCode title description category priority status images location geoLocation upvoteCount commentCount assignedDepartmentName reportedBy createdAt updatedAt resolvedAt')
      .sort('-createdAt')
      .limit(Math.min(Number(limit) || 300, 500));

    return res.json({ success: true, count: issues.length, issues });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/issues/nearby?lat=...&lng=...&radius=10
export const getNearbyIssues = async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusKm = Math.min(Math.max(Number(req.query.radius) || 10, 0.5), 100);

    if (!isValidCoordinate(lat, lng)) {
      return res.status(400).json({ success: false, message: 'Valid lat and lng query parameters are required.' });
    }

    const issues = await Issue.find({
      status: { $nin: ['Rejected', 'Duplicate'] },
      geoLocation: {
        $near: {
          $geometry: { type: 'Point', coordinates: [lng, lat] },
          $maxDistance: radiusKm * 1000,
        },
      },
    })
      .select('issueCode title description category priority status images location geoLocation upvoteCount createdAt')
      .limit(100);

    return res.json({ success: true, count: issues.length, issues });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/issues
export const getIssues = async (req, res) => {
  try {
    const { category, status, priority, q, page = 1, limit = 20 } = req.query;
    const filter = {};
    if (category) filter.category = category;
    if (status) filter.status = status;
    if (priority) filter.priority = priority;
    if (q) filter.$or = [
      { title: { $regex: q, $options: 'i' } },
      { 'location.address': { $regex: q, $options: 'i' } },
    ];

    const skip = (Number(page) - 1) * Number(limit);
    const [issues, total] = await Promise.all([
      Issue.find(filter).populate('reportedBy', 'name').sort('-createdAt').skip(skip).limit(Number(limit)),
      Issue.countDocuments(filter),
    ]);

    res.json({ issues, total, page: Number(page), pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/issues/:id
export const getIssueById = async (req, res) => {
  try {
    const issue = await Issue.findById(req.params.id)
      .populate('reportedBy', 'name email')
      .populate('assignedDepartment', 'name')
      .populate('assignedOfficer', 'name');
    if (!issue) return res.status(404).json({ message: 'Issue not found' });
    res.json(issue);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/issues
export const createIssue = async (req, res) => {
  try {
    const { title, description, category, priority, address, ward, state, district, city, localBody, lat, lng } = req.body;
    const images = req.files?.map(f => `/uploads/${f.filename}`) || [];

    const parsedLat = lat !== undefined && lat !== '' ? Number(lat) : 28.6139;
    const parsedLng = lng !== undefined && lng !== '' ? Number(lng) : 77.2090;

    if ((lat !== undefined && lat !== '' && !isValidCoordinate(parsedLat, parsedLng)) ||
        (lng !== undefined && lng !== '' && !isValidCoordinate(parsedLat, parsedLng))) {
      return res.status(400).json({ message: 'Invalid GPS coordinates provided.' });
    }

    const count = await Issue.countDocuments();
    const issueCode = `CT-${10433 + count}`;

    const issue = await Issue.create({
      issueCode,
      title,
      description,
      category,
      priority: priority || 'Medium',
      status: 'Reported',
      location: {
        address,
        ward: ward || req.user?.ward || 'Ward 12',
        state: state || req.user?.state || 'Delhi',
        district: district || req.user?.district || 'New Delhi',
        city: city || req.user?.city || 'Delhi',
        localBody: localBody || '',
        coordinates: { lat: parsedLat, lng: parsedLng },
      },
      geoLocation: {
        type: 'Point',
        coordinates: [parsedLng, parsedLat], // [longitude, latitude]
      },
      images,
      reportedBy: req.user?._id,
      reporterName: req.user?.name || 'Citizen',
      reporterPhone: req.user?.phone || '',
      timeline: [
        {
          action: 'Reported by Citizen',
          status: 'Reported',
          performedBy: req.user?.name || 'Citizen',
          note: 'Complaint submitted via CivicTrack Citizen Portal',
          timestamp: new Date(),
        },
      ],
    });

    await recordAuditLog({
      admin: { adminId: 'CITIZEN_PORTAL', name: req.user?.name || 'Citizen', role: 'citizen' },
      action: 'NEW_ISSUE_REPORTED',
      targetType: 'Issue',
      targetId: issue.issueCode,
      details: { title: issue.title, category: issue.category, ward: issue.location?.ward },
      ip: req.ip,
    });

    emitIssueEvent('issue:created', issue, {
      actor: req.user?.name || 'Citizen',
      createdAt: issue.createdAt,
    });

    emitEvent('dashboard:stats-updated', { type: 'issue:created', issueCode: issue.issueCode });

    res.status(201).json(issue);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// POST /api/issues/:id/upvote
export const upvoteIssue = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ message: 'Login required to upvote' });

    const existing = await Upvote.findOne({ issue: req.params.id, user: req.user._id });
    if (existing) {
      await existing.deleteOne();
      const updated = await Issue.findByIdAndUpdate(req.params.id, { $inc: { upvoteCount: -1 } }, { new: true });
      emitEvent('issue:upvoted', {
        issueId: req.params.id,
        issueCode: updated?.issueCode,
        title: updated?.title,
        upvoteCount: updated?.upvoteCount || 0,
        upvoted: false,
      });
      return res.json({ upvoted: false, upvoteCount: updated?.upvoteCount || 0 });
    }

    await Upvote.create({ issue: req.params.id, user: req.user._id });
    const issue = await Issue.findByIdAndUpdate(req.params.id, { $inc: { upvoteCount: 1 } }, { new: true });

    await recordAuditLog({
      admin: { adminId: 'CITIZEN_PORTAL', name: req.user?.name || 'Citizen', role: 'citizen' },
      action: 'ISSUE_UPVOTED',
      targetType: 'Issue',
      targetId: issue?.issueCode || req.params.id,
      details: { title: issue?.title, upvoteCount: issue?.upvoteCount },
      ip: req.ip,
    });

    emitEvent('issue:upvoted', {
      issueId: issue._id,
      issueCode: issue.issueCode,
      title: issue.title,
      upvoteCount: issue.upvoteCount,
      upvoted: true,
      actor: req.user?.name || 'Citizen',
    });

    res.json({ upvoted: true, upvoteCount: issue.upvoteCount });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/issues/:id/comments
export const getComments = async (req, res) => {
  try {
    const comments = await Comment.find({ issue: req.params.id })
      .populate('author', 'name role')
      .sort('createdAt');
    res.json(comments);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/issues/:id/comments
export const addComment = async (req, res) => {
  try {
    if (!req.user) return res.status(401).json({ message: 'Login required to comment' });
    const comment = await Comment.create({
      issue: req.params.id,
      author: req.user._id,
      authorName: req.user.name,
      authorRole: req.user.role,
      text: req.body.text,
      isOfficialResponse: req.user.role !== 'citizen',
    });
    const issue = await Issue.findByIdAndUpdate(req.params.id, { $inc: { commentCount: 1 } }, { new: true });
    await comment.populate('author', 'name role');

    await recordAuditLog({
      admin: { adminId: 'CITIZEN_PORTAL', name: req.user?.name || 'Citizen', role: 'citizen' },
      action: 'NEW_COMMENT',
      targetType: 'Issue',
      targetId: issue?.issueCode || req.params.id,
      details: { title: issue?.title, comment: req.body.text },
      ip: req.ip,
    });

    if (issue) {
      emitIssueEvent('issue:commented', issue, {
        actor: req.user?.name || 'Citizen',
        text: req.body.text,
        commentCount: issue.commentCount || 1,
        comment,
      });
    } else {
      emitEvent('issue:commented', {
        issueId: req.params.id,
        actor: req.user?.name || 'Citizen',
        text: req.body.text,
        comment,
      });
    }

    res.status(201).json(comment);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};
