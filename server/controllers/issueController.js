import Issue from '../models/Issue.js';
import Upvote from '../models/Upvote.js';
import Comment from '../models/Comment.js';
import { emitEvent } from '../utils/socket.js';
import { recordAuditLog } from '../middleware/adminAuthMiddleware.js';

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
        coordinates: { lat: Number(lat) || 28.6139, lng: Number(lng) || 77.2090 },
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

    emitEvent('issue:created', {
      issueId: issue._id,
      issueCode: issue.issueCode,
      title: issue.title,
      category: issue.category,
      priority: issue.priority,
      status: issue.status,
      location: issue.location,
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

    emitEvent('issue:commented', {
      issueId: req.params.id,
      issueCode: issue?.issueCode,
      title: issue?.title,
      actor: req.user?.name || 'Citizen',
      text: req.body.text,
      commentCount: issue?.commentCount || 1,
    });

    res.status(201).json(comment);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};
