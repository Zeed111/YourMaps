import CryptoKit
import ExpoModulesCore
import Foundation
import zlib

#if canImport(Valhalla)
import Valhalla
#endif
#if canImport(ValhallaConfigModels)
import ValhallaConfigModels
#endif

/**
 * Local Expo Native Module (iOS) providing:
 * 1. Offline Valhalla routing (`Rallista/valhalla-mobile` 0.6.4 via SPM) against `valhalla_tiles.tar`
 * 2. Zero-OOM 64 KB streaming `gunzipFile` using system `zlib` with progress events and atomic rename
 * 3. Streaming `sha256File` via Apple CryptoKit
 * 4. `excludeFromBackup` setting `isExcludedFromBackup = true` (App Store Guideline 2.23)
 */
public final class YourMapsNativeModule: Module {
  private static let bufferSize = 64 * 1024 // 64 KB streaming chunks
  private static let progressIntervalSec: TimeInterval = 0.12

  private let routerQueue = DispatchQueue(label: "ph.com.yourmaps.valhalla.router")
  #if canImport(Valhalla)
  private var valhallaEngine: Valhalla?
  #endif

  public func definition() -> ModuleDefinition {
    Name("YourMapsNative")

    Events("onDecompressProgress")

    Function("isAvailable") { () -> Bool in
      #if canImport(Valhalla)
      return true
      #else
      return false
      #endif
    }

    AsyncFunction("initRouter") { (tarPath: String) -> Bool in
      let tarUrl = self.resolveUrl(tarPath)
      guard FileManager.default.fileExists(atPath: tarUrl.path) else {
        throw NSError(
          domain: "YourMapsNative",
          code: 404,
          userInfo: [NSLocalizedDescriptionKey: "Valhalla tile archive not found: \(tarUrl.path)"]
        )
      }

      #if canImport(Valhalla)
      return try self.routerQueue.sync {
        let config = try ValhallaConfig(tileExtractTar: tarUrl)
        self.valhallaEngine = try Valhalla(config)
        return true
      }
      #else
      throw NSError(
        domain: "YourMapsNative",
        code: 501,
        userInfo: [NSLocalizedDescriptionKey: "Valhalla SPM framework is not linked in this iOS build."]
      )
      #endif
    }

    AsyncFunction("route") { (requestJson: String) -> String in
      #if canImport(Valhalla)
      return try self.routerQueue.sync {
        guard let engine = self.valhallaEngine else {
          throw NSError(
            domain: "YourMapsNative",
            code: 400,
            userInfo: [NSLocalizedDescriptionKey: "Valhalla router is not initialized. Call initRouter(tarPath) first."]
          )
        }
        return try engine.route(rawRequest: requestJson)
      }
      #else
      throw NSError(
        domain: "YourMapsNative",
        code: 501,
        userInfo: [NSLocalizedDescriptionKey: "Valhalla SPM framework is not linked in this iOS build."]
      )
      #endif
    }

    AsyncFunction("traceRoute") { (requestJson: String) -> String in
      #if canImport(Valhalla)
      return try self.routerQueue.sync {
        guard let engine = self.valhallaEngine else {
          throw NSError(
            domain: "YourMapsNative",
            code: 400,
            userInfo: [NSLocalizedDescriptionKey: "Valhalla router is not initialized. Call initRouter(tarPath) first."]
          )
        }
        return try engine.traceRoute(rawRequest: requestJson)
      }
      #else
      throw NSError(
        domain: "YourMapsNative",
        code: 501,
        userInfo: [NSLocalizedDescriptionKey: "Valhalla SPM framework is not linked in this iOS build."]
      )
      #endif
    }

    AsyncFunction("disposeRouter") { () in
      #if canImport(Valhalla)
      self.routerQueue.sync {
        self.valhallaEngine = nil
      }
      #endif
    }

    AsyncFunction("gunzipFile") { (srcPath: String, destPath: String) -> String in
      let srcUrl = self.resolveUrl(srcPath)
      let destUrl = self.resolveUrl(destPath)

      guard FileManager.default.fileExists(atPath: srcUrl.path) else {
        throw NSError(
          domain: "YourMapsNative",
          code: 404,
          userInfo: [NSLocalizedDescriptionKey: "Source gzip file not found: \(srcUrl.path)"]
        )
      }

      let parentDir = destUrl.deletingLastPathComponent()
      try FileManager.default.createDirectory(at: parentDir, withIntermediateDirectories: true)

      let tmpUrl = parentDir.appendingPathComponent("\(destUrl.lastPathComponent).tmp")
      if FileManager.default.fileExists(atPath: tmpUrl.path) {
        try FileManager.default.removeItem(at: tmpUrl)
      }

      let attrs = try FileManager.default.attributesOfItem(atPath: srcUrl.path)
      let totalBytes = max((attrs[.size] as? Int64) ?? 1, 1)

      guard let gzFile = gzopen(srcUrl.path, "rb") else {
        throw NSError(
          domain: "YourMapsNative",
          code: 500,
          userInfo: [NSLocalizedDescriptionKey: "Failed to open gzip stream: \(srcUrl.path)"]
        )
      }
      gzbuffer(gzFile, UInt32(Self.bufferSize))

      FileManager.default.createFile(atPath: tmpUrl.path, contents: nil)
      let outHandle = try FileHandle(forWritingTo: tmpUrl)

      var buffer = [UInt8](repeating: 0, count: Self.bufferSize)
      var bytesWritten: Int64 = 0
      var lastEmit = Date.distantPast

      do {
        while true {
          let readCount = gzread(gzFile, &buffer, UInt32(Self.bufferSize))
          if readCount < 0 {
            var errNum: Int32 = 0
            let msgPtr = gzerror(gzFile, &errNum)
            let msg = msgPtr.map { String(cString: $0) } ?? "zlib read error \(errNum)"
            throw NSError(
              domain: "YourMapsNative",
              code: Int(errNum),
              userInfo: [NSLocalizedDescriptionKey: "gunzip failed: \(msg)"]
            )
          }
          if readCount == 0 {
            break
          }
          outHandle.write(Data(bytes: buffer, count: Int(readCount)))
          bytesWritten += Int64(readCount)

          let now = Date()
          if now.timeIntervalSince(lastEmit) >= Self.progressIntervalSec {
            lastEmit = now
            let compressedOffset = Int64(gzoffset(gzFile))
            self.emitProgress(
              srcPath: srcUrl.path,
              destPath: destUrl.path,
              bytesRead: min(compressedOffset, totalBytes),
              bytesWritten: bytesWritten,
              totalBytes: totalBytes
            )
          }
        }

        try outHandle.close()
        gzclose(gzFile)

        self.emitProgress(
          srcPath: srcUrl.path,
          destPath: destUrl.path,
          bytesRead: totalBytes,
          bytesWritten: bytesWritten,
          totalBytes: totalBytes
        )

        if FileManager.default.fileExists(atPath: destUrl.path) {
          try FileManager.default.removeItem(at: destUrl)
        }
        try FileManager.default.moveItem(at: tmpUrl, to: destUrl)
        return destUrl.path
      } catch {
        try? outHandle.close()
        gzclose(gzFile)
        try? FileManager.default.removeItem(at: tmpUrl)
        throw error
      }
    }

    AsyncFunction("unzipFile") { (srcPath: String, destDir: String) -> String in
      let srcUrl = self.resolveUrl(srcPath)
      let outUrl = self.resolveUrl(destDir)
      guard FileManager.default.fileExists(atPath: srcUrl.path) else {
        throw NSError(
          domain: "YourMapsNative",
          code: 404,
          userInfo: [NSLocalizedDescriptionKey: "Source zip file not found: \(srcUrl.path)"]
        )
      }
      try FileManager.default.createDirectory(at: outUrl, withIntermediateDirectories: true)
      try self.extractZipWithZlib(srcUrl: srcUrl, destDir: outUrl)
      return outUrl.path
    }

    AsyncFunction("sha256File") { (filePath: String) -> String in
      let url = self.resolveUrl(filePath)
      guard FileManager.default.fileExists(atPath: url.path) else {
        throw NSError(
          domain: "YourMapsNative",
          code: 404,
          userInfo: [NSLocalizedDescriptionKey: "File not found for sha256: \(url.path)"]
        )
      }
      let handle = try FileHandle(forReadingFrom: url)
      defer { try? handle.close() }

      var hasher = SHA256()
      while autoreleasepool(invoking: {
        let chunk = handle.readData(ofLength: Self.bufferSize)
        if chunk.isEmpty {
          return false
        }
        hasher.update(data: chunk)
        return true
      }) {}

      let digest = hasher.finalize()
      return digest.map { String(format: "%02x", $0) }.joined()
    }

    AsyncFunction("excludeFromBackup") { (dirPath: String) -> Bool in
      var url = self.resolveUrl(dirPath)
      if !FileManager.default.fileExists(atPath: url.path) {
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
      }
      var resourceValues = URLResourceValues()
      resourceValues.isExcludedFromBackup = true
      try url.setResourceValues(resourceValues)
      return true
    }
  }

  private func emitProgress(
    srcPath: String,
    destPath: String,
    bytesRead: Int64,
    bytesWritten: Int64,
    totalBytes: Int64
  ) {
    let ratio = min(max(Double(bytesRead) / Double(totalBytes), 0.0), 1.0)
    sendEvent(
      "onDecompressProgress",
      [
        "srcPath": srcPath,
        "destPath": destPath,
        "bytesRead": Double(bytesRead),
        "bytesWritten": Double(bytesWritten),
        "totalBytes": Double(totalBytes),
        "progress": ratio,
      ]
    )
  }

  private func resolveUrl(_ rawPath: String) -> URL {
    let trimmed = rawPath.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.hasPrefix("file://"), let url = URL(string: trimmed) {
      return url
    }
    return URL(fileURLWithPath: trimmed)
  }

  /// Zero-dependency ZIP extractor using system `zlib` (supports STORED=0 and DEFLATE=8 entries).
  private func extractZipWithZlib(srcUrl: URL, destDir: URL) throws {
    let data = try Data(contentsOf: srcUrl, options: .mappedIfSafe)
    let totalBytes = max(Int64(data.count), 1)
    let canonicalDest = destDir.standardizedFileURL.path

    // Locate End of Central Directory record (0x06054b50)
    guard data.count >= 22 else {
      throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Invalid ZIP archive (too small)"])
    }
    let minOffset = max(0, data.count - 65557)
    var eocdOffset = -1
    var cursor = data.count - 22
    while cursor >= minOffset {
      if readUInt32LE(data, cursor) == 0x06054b50 {
        eocdOffset = cursor
        break
      }
      cursor -= 1
    }
    guard eocdOffset >= 0 else {
      throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Invalid ZIP archive (missing EOCD)"])
    }

    let entryCount = Int(readUInt16LE(data, eocdOffset + 10))
    var cdOffset = Int(readUInt32LE(data, eocdOffset + 16))
    var bytesWritten: Int64 = 0
    var lastEmit = Date.distantPast

    for _ in 0..<entryCount {
      guard cdOffset + 46 <= data.count, readUInt32LE(data, cdOffset) == 0x02014b50 else {
        throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Corrupt ZIP central directory"])
      }
      let method = readUInt16LE(data, cdOffset + 10)
      let compressedSize = Int(readUInt32LE(data, cdOffset + 20))
      let nameLen = Int(readUInt16LE(data, cdOffset + 28))
      let extraLen = Int(readUInt16LE(data, cdOffset + 30))
      let commentLen = Int(readUInt16LE(data, cdOffset + 32))
      let localHeaderOffset = Int(readUInt32LE(data, cdOffset + 42))

      let nameStart = cdOffset + 46
      let nameEnd = nameStart + nameLen
      guard nameEnd <= data.count,
            let entryName = String(data: data.subdata(in: nameStart..<nameEnd), encoding: .utf8)
      else {
        throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Invalid ZIP entry filename"])
      }
      cdOffset = nameEnd + extraLen + commentLen

      let targetUrl = destDir.appendingPathComponent(entryName).standardizedFileURL
      if targetUrl.path != canonicalDest && !targetUrl.path.hasPrefix(canonicalDest + "/") {
        throw NSError(domain: "YourMapsNative", code: 403, userInfo: [NSLocalizedDescriptionKey: "Blocked unsafe zip entry path: \(entryName)"])
      }

      if entryName.hasSuffix("/") {
        try FileManager.default.createDirectory(at: targetUrl, withIntermediateDirectories: true)
        continue
      }

      try FileManager.default.createDirectory(at: targetUrl.deletingLastPathComponent(), withIntermediateDirectories: true)

      guard localHeaderOffset + 30 <= data.count, readUInt32LE(data, localHeaderOffset) == 0x04034b50 else {
        throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Corrupt ZIP local header for \(entryName)"])
      }
      let localNameLen = Int(readUInt16LE(data, localHeaderOffset + 26))
      let localExtraLen = Int(readUInt16LE(data, localHeaderOffset + 28))
      let payloadStart = localHeaderOffset + 30 + localNameLen + localExtraLen
      let payloadEnd = payloadStart + compressedSize
      guard payloadEnd <= data.count else {
        throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Truncated ZIP entry: \(entryName)"])
      }

      let compressedSlice = data.subdata(in: payloadStart..<payloadEnd)
      let outputData: Data
      switch method {
      case 0:
        outputData = compressedSlice
      case 8:
        outputData = try rawInflate(compressedSlice)
      default:
        throw NSError(domain: "YourMapsNative", code: 422, userInfo: [NSLocalizedDescriptionKey: "Unsupported ZIP compression method \(method) for \(entryName)"])
      }

      try outputData.write(to: targetUrl, options: .atomic)
      bytesWritten += Int64(outputData.count)

      let now = Date()
      if now.timeIntervalSince(lastEmit) >= Self.progressIntervalSec {
        lastEmit = now
        emitProgress(
          srcPath: srcUrl.path,
          destPath: destDir.path,
          bytesRead: min(Int64(payloadEnd), totalBytes),
          bytesWritten: bytesWritten,
          totalBytes: totalBytes
        )
      }
    }

    emitProgress(
      srcPath: srcUrl.path,
      destPath: destDir.path,
      bytesRead: totalBytes,
      bytesWritten: bytesWritten,
      totalBytes: totalBytes
    )
  }

  private func rawInflate(_ input: Data) throws -> Data {
    if input.isEmpty { return Data() }
    var stream = z_stream()
    let initStatus = inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size))
    guard initStatus == Z_OK else {
      throw NSError(domain: "YourMapsNative", code: Int(initStatus), userInfo: [NSLocalizedDescriptionKey: "zlib inflateInit2 failed"])
    }
    defer { inflateEnd(&stream) }

    var output = Data()
    var outBuf = [UInt8](repeating: 0, count: Self.bufferSize)

    let status: Int32 = input.withUnsafeBytes { rawIn in
      guard let inBase = rawIn.bindMemory(to: Bytef.self).baseAddress else { return Z_DATA_ERROR }
      stream.next_in = UnsafeMutablePointer(mutating: inBase)
      stream.avail_in = uInt(input.count)

      var ret: Int32 = Z_OK
      while ret == Z_OK {
        ret = outBuf.withUnsafeMutableBytes { rawOut in
          guard let outBase = rawOut.bindMemory(to: Bytef.self).baseAddress else { return Z_MEM_ERROR }
          stream.next_out = outBase
          stream.avail_out = uInt(Self.bufferSize)
          return inflate(&stream, Z_NO_FLUSH)
        }
        let produced = Self.bufferSize - Int(stream.avail_out)
        if produced > 0 {
          output.append(contentsOf: outBuf[0..<produced])
        }
      }
      return ret
    }

    guard status == Z_STREAM_END || status == Z_OK else {
      throw NSError(domain: "YourMapsNative", code: Int(status), userInfo: [NSLocalizedDescriptionKey: "zlib raw inflate failed (\(status))"])
    }
    return output
  }

  private func readUInt16LE(_ data: Data, _ offset: Int) -> UInt16 {
    return UInt16(data[offset]) | (UInt16(data[offset + 1]) << 8)
  }

  private func readUInt32LE(_ data: Data, _ offset: Int) -> UInt32 {
    return UInt32(data[offset])
      | (UInt32(data[offset + 1]) << 8)
      | (UInt32(data[offset + 2]) << 16)
      | (UInt32(data[offset + 3]) << 24)
  }
}
