import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import auth from '../middleware/auth.js';
import Book from '../models/Book.js';
import Series from '../models/Series.js';

const contentHashPattern = /^[a-f\d]{64}$/i;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 }, // 200 MB
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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

function isMissingObjectError(error) {
  const code = error?.name || error?.Code || error?.code;
  return code === 'NoSuchKey' || code === 'NotFound' || error?.$metadata?.httpStatusCode === 404;
}

async function resolveSeriesId(userId, { seriesId, seriesName }) {
  if (seriesName !== undefined) {
    const trimmed = typeof seriesName === 'string' ? seriesName.trim() : '';
    if (!trimmed) {
      return { seriesId: null };
    }

    let series = await Series.findOne({
      userId,
      name: new RegExp(`^${escapeRegex(trimmed)}$`, 'i'),
    });

    if (!series) {
      series = await Series.create({ userId, name: trimmed });
    }

    return { seriesId: series._id };
  }

  if (seriesId === null || seriesId === '') {
    return { seriesId: null };
  }

  if (!mongoose.isValidObjectId(seriesId)) {
    return { error: { status: 400, message: 'seriesId must be a valid ID.' } };
  }

  const seriesExists = await Series.exists({ _id: seriesId, userId });
  if (!seriesExists) {
    return { error: { status: 404, message: 'Series not found.' } };
  }

  return { seriesId };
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

  router.post('/upload', upload.single('file'), async (request, response, next) => {
    const file = request.file;
    const {
      contentHash: submittedHash,
      title,
      author,
      seriesId: submittedSeriesId,
      seriesName: submittedSeriesName,
      volumeNumber: submittedVolumeNumber,
    } = request.body ?? {};

    if (!file) {
      return response.status(400).json({ error: 'An EPUB file is required.' });
    }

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

      const resolvedTitle = typeof title === 'string' && title.trim()
        ? title.trim()
        : file.originalname.replace(/\.epub$/i, '');
      const resolvedAuthor = typeof author === 'string' && author.trim()
        ? author.trim()
        : 'Unknown';

      let seriesId = null;
      if (submittedSeriesName !== undefined || (submittedSeriesId !== undefined && submittedSeriesId !== '')) {
        const resolved = await resolveSeriesId(request.userId, {
          seriesId: submittedSeriesId,
          seriesName: submittedSeriesName,
        });
        if (resolved.error) {
          return response.status(resolved.error.status).json({ error: resolved.error.message });
        }
        seriesId = resolved.seriesId;
      }

      const parsedVolume = submittedVolumeNumber !== undefined && submittedVolumeNumber !== ''
        ? Number(submittedVolumeNumber)
        : null;
      if (parsedVolume !== null && !Number.isFinite(parsedVolume)) {
        return response.status(400).json({ error: 'volumeNumber must be a valid number.' });
      }

      const storageDriver = getStorageDriverOrRespond(getStorageDriver, response);
      if (!storageDriver) {
        return;
      }

      const storageKey = `users/${request.userId}/books/${contentHash}.epub`;
      const book = await findOrCreatePendingBook(request.userId, contentHash, {
        title: resolvedTitle,
        author: resolvedAuthor,
        fileSizeBytes: file.size,
        seriesId,
        volumeNumber: parsedVolume,
        storageKey,
        uploadStatus: 'pending',
      });

      if (!book) {
        return response.status(404).json({ error: 'Book not found.' });
      }

      if (book.uploadStatus === 'ready') {
        return response.json({ deduplicated: true, book });
      }

      if (typeof storageDriver.uploadBuffer === 'function') {
        await storageDriver.uploadBuffer(storageKey, file.buffer, 'application/epub+zip');
      } else {
        const uploadUrl = await storageDriver.getSignedUploadUrl(storageKey, 'application/epub+zip');
        const putResponse = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/epub+zip' },
          body: file.buffer,
        });
        if (!putResponse.ok) {
          throw new Error(`Object storage upload failed with status ${putResponse.status}.`);
        }
      }

      const ready = await Book.findOneAndUpdate(
        { _id: book._id, userId: request.userId },
        { $set: { uploadStatus: 'ready' } },
        { new: true, runValidators: true },
      );

      return response.status(201).json({ deduplicated: false, book: ready || book });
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
        const resolved = await resolveSeriesId(request.userId, { seriesId });
        if (resolved.error) {
          return response.status(resolved.error.status).json({ error: resolved.error.message });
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

  router.patch('/:id', async (request, response, next) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
      return response.status(400).json({ error: 'Invalid book ID.' });
    }

    const { title, author, seriesId, seriesName, volumeNumber } = request.body ?? {};
    const updates = {};

    try {
      if (title !== undefined) {
        if (typeof title !== 'string' || !title.trim()) {
          return response.status(400).json({ error: 'title must be a non-empty string.' });
        }
        updates.title = title.trim();
      }

      if (author !== undefined) {
        if (typeof author !== 'string' || !author.trim()) {
          return response.status(400).json({ error: 'author must be a non-empty string.' });
        }
        updates.author = author.trim();
      }

      if (seriesName !== undefined || seriesId !== undefined) {
        const resolved = await resolveSeriesId(request.userId, { seriesId, seriesName });
        if (resolved.error) {
          return response.status(resolved.error.status).json({ error: resolved.error.message });
        }
        updates.seriesId = resolved.seriesId;
      }

      if (volumeNumber !== undefined) {
        if (volumeNumber === null || volumeNumber === '') {
          updates.volumeNumber = null;
        } else {
          const parsed = Number(volumeNumber);
          if (!Number.isFinite(parsed)) {
            return response.status(400).json({ error: 'volumeNumber must be a valid number.' });
          }
          updates.volumeNumber = parsed;
        }
      }

      const book = await Book.findOneAndUpdate(
        { _id: request.params.id, userId: request.userId },
        { $set: updates },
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

  router.delete('/:id', async (request, response, next) => {
    if (!mongoose.isValidObjectId(request.params.id)) {
      return response.status(400).json({ error: 'Invalid book ID.' });
    }

    try {
      const book = await Book.findOne({ _id: request.params.id, userId: request.userId });
      if (!book) {
        return response.status(404).json({ error: 'Book not found.' });
      }

      if (book.storageKey) {
        const storageDriver = getStorageDriverOrRespond(getStorageDriver, response);
        if (!storageDriver) {
          return;
        }

        try {
          await storageDriver.deleteObject(book.storageKey);
        } catch (error) {
          if (!isMissingObjectError(error)) {
            throw error;
          }
        }
      }

      await Book.deleteOne({ _id: book._id, userId: request.userId });
      return response.json({ deleted: true, id: book._id });
    } catch (error) {
      return handleBookError(error, response, next);
    }
  });

  return router;
}