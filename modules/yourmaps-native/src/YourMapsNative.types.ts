export interface DecompressProgressEvent {
  srcPath: string;
  destPath: string;
  bytesRead: number;
  bytesWritten: number;
  totalBytes: number;
  /** Progress ratio between 0 and 1 based on compressed input bytes read. */
  progress: number;
}

export type YourMapsNativeEvents = {
  onDecompressProgress: (event: DecompressProgressEvent) => void;
};

export interface YourMapsNativeModuleShape {
  isAvailable(): boolean;
  initRouter(tarPath: string): Promise<boolean>;
  route(requestJson: string): Promise<string>;
  traceRoute(requestJson: string): Promise<string>;
  disposeRouter(): Promise<void>;
  gunzipFile(srcPath: string, destPath: string): Promise<string>;
  unzipFile(srcPath: string, destDir: string): Promise<string>;
  sha256File(filePath: string): Promise<string>;
  excludeFromBackup(dirPath: string): Promise<boolean>;
  addListener?: (
    eventName: 'onDecompressProgress',
    listener: (event: DecompressProgressEvent) => void
  ) => { remove: () => void };
}
