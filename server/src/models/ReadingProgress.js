import mongoose from 'mongoose';

const readingProgressSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  bookId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Book',
    required: true,
  },
  anchor: {
    chapterIdx: Number,
    fraction: Number,
    cfi: String,
    pct: Number,
  },
  rev: {
    type: Number,
    default: 1,
  },
  clientUpdatedAt: Date,
  deviceId: String,
});

readingProgressSchema.index({ userId: 1, bookId: 1 }, { unique: true });

const ReadingProgress = mongoose.models.ReadingProgress
  || mongoose.model('ReadingProgress', readingProgressSchema);

export default ReadingProgress;
