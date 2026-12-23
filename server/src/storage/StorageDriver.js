export default class StorageDriver {
  async getSignedUploadUrl() {
    throw new Error('getSignedUploadUrl() must be implemented by a storage driver.');
  }

  async getSignedDownloadUrl() {
    throw new Error('getSignedDownloadUrl() must be implemented by a storage driver.');
  }

  async deleteObject() {
    throw new Error('deleteObject() must be implemented by a storage driver.');
  }
}
