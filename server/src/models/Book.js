import mongoose from 'mongoose';

const bookSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    contentHash: {
      type: String,
      required: true,
      lowercase: true,
      match: /^[a-f0-9]{64}$/,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    author: {
      type: String,
      required: true,
      trim: true,
    },
    seriesId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Series',
      default: null,
    },
    volumeNumber: {
      type: Number,
      default: null,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    storageKey: {
      type: String,
      required: true,
    },
    uploadStatus: {
      type: String,
      enum: ['pending', 'ready'],
      default: 'pending',
    },
  },
  { timestamps: true },
);

bookSchema.index({ userId: 1, contentHash: 1 }, { unique: true });
bookSchema.index({ userId: 1, seriesId: 1, volumeNumber: 1 });

const Book = mongoose.models.Book || mongoose.model('Book', bookSchema);

export default Book;