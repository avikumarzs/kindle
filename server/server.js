import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { connectDb } from './src/config/db.js';
import S3CompatibleDriver from './src/storage/S3CompatibleDriver.js';
import authRoutes from './src/routes/auth.js';
import createBooksRouter from './src/routes/books.js';
import progressRoutes from './src/routes/progress.js';

const app = express();
const port = process.env.PORT || 3000;
let storageDriver;

function getStorageDriver() {
  if (!storageDriver) {
    storageDriver = new S3CompatibleDriver();
  }
  return storageDriver;
}

app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
}));
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/books', createBooksRouter({ getStorageDriver }));
app.use('/api/progress', progressRoutes);

app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

async function startServer() {
  try {
    await connectDb();
  } catch (error) {
    console.error(error.message, { cause: error.cause });
    process.exitCode = 1;
    return;
  }

  app.listen(port, () => {
    console.info(`Server listening on port ${port}.`);
  });
}

startServer();