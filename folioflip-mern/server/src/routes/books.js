import express from 'express';
import mongoose from 'mongoose';
import auth from '../middleware/auth.js';
import Book from '../models/Book.js';
import Series from '../models/Series.js';

const contentHashPattern = /^[a-f\d]{64}$/i;

function handleBookError(error, response, next) {
  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return response.status(400).json({ error: error.message });
  }

  return next(error);
}

function getStorageDriverOrRespond(getStorageDriver, response) {
  try {
    return getStorageDriver();
  } catch (error) {
    console.error('Unable to initialize object storage.', error);
    response.status(503).json({ error: 'Object storage is unavailable.' });
    return null;
  }
}

async function findOrCreatePendingBook(userId, contentHash, fields) {
  try {
    return await Book.findOneAndUpdate(
      { userId, contentHash, uploadStatus: { $ne: 'ready' } },
      {
        $set: fields,
        $setOnInsert: { userId, contentHash },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }

    const existing = await Book.findOne({ userId, contentHash });
    if (!existing || existing.uploadStatus === 'ready') {
      return existing;
    }

    const updated = await Book.findOneAndUpdate(
      { _id: existing._id, userId, uploadStatus: { $ne: 'ready' } },
      { $set: fields },
      { new: true, runValidators: true },
    );

    return updated || Book.findOne({ userId, contentHash });
  }
}

export default function createBooksRouter({ getStorageDriver }) {
  if (typeof getStorageDriver !== 'function') {
    throw new TypeError('createBooksRouter requires a getStorageDriver function.');
  }

  const router = express.Router();
  router.use(auth);

  router.get('/', async (request, response, next) => {
    try {
      const books = await Book.find({ userId: request.userId }).sort({ updatedAt: -1 });
      return response.json(books);
    } catch (error) {
      return handleBookError(error, response, next);
    }
  });

  router.post('/init-upload', async (request, response, next) => {
    const {
      contentHash: submittedHash,
      title,
      author,
      fileSizeBytes,
      seriesId: submittedSeriesId,
      volumeNumber: submittedVolumeNumber,
    } = request.body ?? {};

    if (typeof submittedHash !== 'string' || !contentHashPattern.test(submittedHash)) {
      return response.status(400).json({ error: 'contentHash must be a 64-character SHA-256 hex string.' });
    }

    const contentHash = submittedHash.toLowerCase();

    try {
      const readyBook = await Book.findOne({
        userId: request.userId,
        contentHash,
        uploadStatus: 'ready',
      });
      if (readyBook) {
        return response.json({ deduplicated: true, book: readyBook });
      }

      if (
        typeof title !== 'string'
        || !title.trim()
        || typeof author !== 'string'
        || !author.trim()
        || !Number.isInteger(fileSizeBytes)
        || fileSizeBytes < 0
        || (
          submittedVolumeNumber !== undefined
          && submittedVolumeNumber !== null
          && !Number.isFinite(submittedVolumeNumber)
        )
      ) {
        return response.status(400).json({
          error: 'title, author, and a non-negative integer fileSizeBytes are required.',
        });
      }

      const seriesId = submittedSeriesId ?? null;
      if (seriesId !== null) {
        if (!mongoose.isValidObjectId(seriesId)) {
          return response.status(400).json({ error: 'seriesId must be a valid ID.' });
        }

        const seriesExists = await Series.exists({ _id: seriesId, userId: request.userId });
        if (!seriesExists) {
          return response.status(404).json({ error: 'Series not found.' });
        }
      }

      const storageDriver = getStorageDriverOrRespond(getStorageDriver, response);
      if (!storageDriver) {
        return;
      }

      const storageKey = `users/${request.userId}/books/${contentHash}.epub`;
      const book = await findOrCreatePendingBook(request.userId, contentHash, {
        title: title.trim(),
        author: author.trim(),
        fileSizeBytes,
        seriesId,
        volumeNumber: submittedVolumeNumber ?? null,
        storageKey,
        uploadStatus: 'pending',
      });

      if (!book) {
        return response.status(404).json({ error: 'Book not found.' });
      }

      if (book.uploadStatus === 'ready') {
        return response.json({ deduplicated: true, book });
      }

      const uploadUrl = await storageDriver.getSignedUploadUrl(storageKey, 'application/epub+zip');
      return response.json({ deduplicated: false, book, uploadUrl });
    } catch (error) {
      return handleBookError(error, response, next);
    }
  });

  router.post('/:id/complete-upload', async (request, response, next) => {
    try {
      const book = await Book.findOneAndUpdate(
        { _id: request.params.id, userId: request.userId },
        { $set: { uploadStatus: 'ready' } },
        { new: true, runValidators: true },
      );

      if (!book) {
        return response.status(404).json({ error: 'Book not found.' });
      }

      return response.json({ book });
    } catch (error) {
      return handleBookError(error, response, next);
    }
  });

  router.get('/:id/download-url', async (request, response, next) => {
    try {
      const book = await Book.findOne({
        _id: request.params.id,
        userId: request.userId,
        uploadStatus: 'ready',
      });

      if (!book) {
        return response.status(404).json({ error: 'Ready book not found.' });
      }

      const storageDriver = getStorageDriverOrRespond(getStorageDriver, response);
      if (!storageDriver) {
        return;
      }

      const downloadUrl = await storageDriver.getSignedDownloadUrl(book.storageKey);
      return response.json({ downloadUrl });
    } catch (error) {
      return handleBookError(error, response, next);
    }
  });

  return router;
}
