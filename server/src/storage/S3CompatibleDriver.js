import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import StorageDriver from './StorageDriver.js';

export default class S3CompatibleDriver extends StorageDriver {
  constructor({
    endpoint = process.env.B2_ENDPOINT,
    region = process.env.B2_REGION,
    bucket = process.env.B2_BUCKET,
    accessKeyId = process.env.B2_ACCESS_KEY_ID,
    secretAccessKey = process.env.B2_SECRET_ACCESS_KEY,
  } = {}) {
    super();

    if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) {
      throw new Error('B2_ENDPOINT, B2_REGION, B2_BUCKET, B2_ACCESS_KEY_ID, and B2_SECRET_ACCESS_KEY must be set.');
    }

    this.bucket = bucket;
    this.client = new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  async uploadBuffer(key, body, contentType = 'application/epub+zip') {
    return this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }));
  }

  getSignedUploadUrl(key, contentType, expiresIn = 3600) {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
    });

    return getSignedUrl(this.client, command, { expiresIn });
  }

  getSignedDownloadUrl(key, expiresIn = 3600) {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });

    return getSignedUrl(this.client, command, { expiresIn });
  }

  async deleteObject(key) {
    return this.client.send(new DeleteObjectCommand({
      Bucket: this.bucket,
      Key: key,
    }));
  }
}