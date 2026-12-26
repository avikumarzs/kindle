import mongoose from 'mongoose';

const seriesSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
  },
  { timestamps: true },
);

seriesSchema.index({ userId: 1, name: 1 }, { unique: true });

const Series = mongoose.models.Series || mongoose.model('Series', seriesSchema);

export default Series;