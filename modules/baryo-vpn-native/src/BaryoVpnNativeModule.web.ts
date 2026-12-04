import { registerWebModule, NativeModule } from 'expo';

class BaryoVpnNativeModule extends NativeModule<Record<string, never>> {
  private unavailable(): never {
    throw new Error('Baryo VPN requires an Android development build because it uses Android VpnService and libXray.');
  }

  async requestPermissionAsync() { return this.unavailable(); }
  async startVpnAsync() { return this.unavailable(); }
  async stopVpnAsync() { return this.unavailable(); }
  cancelPing() { }
  async getIncomingConfigAsync() { return null; }
  async hasIncomingConfigAsync() { return false; }
  async validateConfigAsync() { return this.unavailable(); }
  async testProfileAsync() { return this.unavailable(); }
  async saveSecretAsync() { return this.unavailable(); }
  async getSecretAsync() { return this.unavailable(); }
  async deleteSecretAsync() { return this.unavailable(); }
  async setStartOnBootAsync() { return this.unavailable(); }
  async openAndroidVpnSettingsAsync() { return this.unavailable(); }
  getStatus() {
    return {
      state: 'disconnected',
      profileName: '',
      error: 'Android build required',
      startedAt: 0,
      downloadBytes: 0,
      uploadBytes: 0,
      downloadRate: 0,
      uploadRate: 0,
      totalDownloadBytes: 0,
      totalUploadBytes: 0,
    };
  }
  getLogs() { return []; }
  clearLogs() { }
}

export default registerWebModule(BaryoVpnNativeModule, 'BaryoVpnNative');
