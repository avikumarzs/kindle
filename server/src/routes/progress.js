import express from 'express';
import mongoose from 'mongoose';
import auth from '../middleware/auth.js';
import Book from '../models/Book.js';
import ReadingProgress from '../models/ReadingProgress.js';

function isValidAnchor(anchor) {
  if (!anchor || typeof anchor !== 'object') {
    return false;
  }

  const { chapterIdx, fraction, cfi, pct } = anchor;
  const hasChapter = chapterIdx === undefined || (Number.isInteger(chapterIdx) && chapterIdx >= 0);
  const hasFraction = fraction === undefined || (typeof fraction === 'number' && Number.isFinite(fraction) && fraction >= 0 && fraction <= 1);
  const hasCfi = cfi === undefined || typeof cfi === 'string';
  const hasPct = pct === undefined || (typeof pct === 'number' && Number.isFinite(pct) && pct >= 0 && pct <= 100);

  return hasChapter && hasFraction && hasCfi && hasPct;
}

function handleProgressError(error, response, next) {
  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return response.status(400).json({ error: error.message });
  }

  return next(error);
}

const router = express.Router();
router.use(auth);

// GET /api/progress/:bookId
router.get('/:bookId', async (request, response, next) => {
  const { bookId } = request.params;
  if (!mongoose.isValidObjectId(bookId)) {
    return response.status(400).json({ error: 'Invalid bookId.' });
  }

  try {
    const bookExists = await Book.exists({ _id: bookId, userId: request.userId });
    if (!bookExists) {
      return response.status(404).json({ error: 'Book not found.' });
    }

    const progress = await ReadingProgress.findOne({
      userId: request.userId,
      bookId,
    });

    if (!progress) {
      return response.json({ progress: null });
    }

    return response.json({ progress });
  } catch (error) {
    return handleProgressError(error, response, next);
  }
});

// PUT /api/progress/:bookId
router.put('/:bookId', async (request, response, next) => {
  const { bookId } = request.params;
  if (!mongoose.isValidObjectId(bookId)) {
    return response.status(400).json({ error: 'Invalid bookId.' });
  }

  const { anchor, rev, clientUpdatedAt, deviceId } = request.body ?? {};

  if (!isValidAnchor(anchor)) {
    return response.status(400).json({
      error: 'anchor must be an object with valid chapterIdx, fraction (0-1), cfi, and pct (0-100) fields.',
    });
  }

  if (rev !== undefined && (!Number.isInteger(rev) || rev < 1)) {
    return response.status(400).json({ error: 'rev must be a positive integer when provided.' });
  }

  const parsedUpdatedAt = clientUpdatedAt ? new Date(clientUpdatedAt) : new Date();
  if (Number.isNaN(parsedUpdatedAt.getTime())) {
    return response.status(400).json({ error: 'clientUpdatedAt must be a valid date.' });
  }

  try {
    const bookExists = await Book.exists({ _id: bookId, userId: request.userId });
    if (!bookExists) {
      return response.status(404).json({ error: 'Book not found.' });
    }

    const existing = await ReadingProgress.findOne({
      userId: request.userId,
      bookId,
    });

    // First-time write
    if (!existing) {
      const created = await ReadingProgress.create({
        userId: request.userId,
        bookId,
        anchor: {
          chapterIdx: anchor.chapterIdx ?? 0,
          fraction: anchor.fraction ?? 0,
          cfi: anchor.cfi ?? '',
          pct: anchor.pct ?? 0,
        },
        rev: rev ?? 1,
        clientUpdatedAt: parsedUpdatedAt,
        deviceId: deviceId ?? 'unknown',
      });

      return response.status(201).json({ progress: created });
    }

    // Guarded optimistic concurrency on rev
    if (typeof rev === 'number' && rev <= existing.rev) {
      return response.status(409).json({
        error: 'Stale progress revision.',
        serverRev: existing.rev,
        progress: existing,
      });
    }

    const nextRev = typeof rev === 'number' ? rev : existing.rev + 1;

    const updated = await ReadingProgress.findOneAndUpdate(
      { _id: existing._id, userId: request.userId, rev: existing.rev },
      {
        $set: {
          anchor: {
            chapterIdx: anchor.chapterIdx ?? existing.anchor?.chapterIdx ?? 0,
            fraction: anchor.fraction ?? existing.anchor?.fraction ?? 0,
            cfi: anchor.cfi ?? existing.anchor?.cfi ?? '',
            pct: anchor.pct ?? existing.anchor?.pct ?? 0,
          },
          rev: nextRev,
          clientUpdatedAt: parsedUpdatedAt,
          deviceId: deviceId ?? existing.deviceId ?? 'unknown',
        },
      },
      { new: true, runValidators: true },
    );

    if (!updated) {
      const latest = await ReadingProgress.findById(existing._id);
      return response.status(409).json({
        error: 'Concurrent progress update conflict.',
        serverRev: latest?.rev,
        progress: latest,
      });
    }

    return response.json({ progress: updated });
  } catch (error) {
    if (error.code === 11000) {
      const latest = await ReadingProgress.findOne({ userId: request.userId, bookId });
      return response.status(409).json({
        error: 'Concurrent progress creation conflict.',
        progress: latest,
      });
    }
    return handleProgressError(error, response, next);
  }
});

export default router;