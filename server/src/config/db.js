import mongoose from 'mongoose';

export async function connectDb() {
  const { MONGODB_URI } = process.env;

  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI is not set. Add it to server/.env before starting the server.');
  }

  try {
    await mongoose.connect(MONGODB_URI);
    console.info('Connected to MongoDB.');
  } catch (error) {
    throw new Error('Failed to connect to MongoDB.', { cause: error });
  }
}
