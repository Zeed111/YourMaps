package expo.modules.yourmapsnative

import android.net.Uri
import com.valhalla.valhalla.Valhalla
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import java.util.zip.ZipInputStream

/**
 * Local Expo Native Module providing:
 * 1. Offline Valhalla routing (`io.github.rallista:valhalla-mobile:0.6.4`) against local `valhalla_tiles.tar`
 * 2. Zero-OOM 64 KB streaming `gunzipFile` & `unzipFile` with progress events and atomic rename
 * 3. Streaming `sha256File` checksum verification
 * 4. `excludeFromBackup` (no-op on Android)
 */
class YourMapsNativeModule : Module() {

  companion object {
    private const val BUFFER_SIZE = 64 * 1024 // 64 KB streaming chunks (< 1 MB peak RAM)
    private const val PROGRESS_INTERVAL_MS = 120L
  }

  private val routerLock = Any()
  private var activeConfigPath: String? = null
  private var valhallaEngine: Valhalla? = null

  override fun definition() = ModuleDefinition {
    Name("YourMapsNative")

    Events("onDecompressProgress")

    Function("isAvailable") {
      try {
        Class.forName(Valhalla::class.java.name)
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("initRouter") { tarPath: String ->
      val tarFile = resolveFile(tarPath)
      if (!tarFile.exists() || !tarFile.isFile) {
        throw IllegalArgumentException("Valhalla tile archive not found: ${tarFile.absolutePath}")
      }
      synchronized(routerLock) {
        val configFile = writeValhallaConfig(tarFile)
        valhallaEngine?.close()
        valhallaEngine = null
        valhallaEngine = Valhalla(configFile.absolutePath)
        activeConfigPath = configFile.absolutePath
        true
      }
    }

    AsyncFunction("route") { requestJson: String ->
      synchronized(routerLock) {
        val engine = valhallaEngine
          ?: throw IllegalStateException("Valhalla router is not initialized. Call initRouter(tarPath) first.")
        engine.routeRaw(requestJson)
      }
    }

    AsyncFunction("traceRoute") { requestJson: String ->
      synchronized(routerLock) {
        val engine = valhallaEngine
          ?: throw IllegalStateException("Valhalla router is not initialized. Call initRouter(tarPath) first.")
        engine.traceRouteRaw(requestJson)
      }
    }

    AsyncFunction("disposeRouter") {
      synchronized(routerLock) {
        valhallaEngine?.close()
        valhallaEngine = null
        activeConfigPath = null
      }
    }

    AsyncFunction("gunzipFile") { srcPath: String, destPath: String ->
      val srcFile = resolveFile(srcPath)
      val destFile = resolveFile(destPath)
      if (!srcFile.exists() || !srcFile.isFile) {
        throw IllegalArgumentException("Source gzip file not found: ${srcFile.absolutePath}")
      }
      destFile.parentFile?.mkdirs()

      val tmpFile = File(destFile.parentFile, "${destFile.name}.tmp")
      if (tmpFile.exists()) tmpFile.delete()

      val totalBytes = srcFile.length().coerceAtLeast(1L)
      var bytesWritten = 0L
      var lastEmitMs = 0L

      try {
        FileInputStream(srcFile).use { rawIn ->
          val countingIn = CountingInputStream(BufferedInputStream(rawIn, BUFFER_SIZE))
          GZIPInputStream(countingIn, BUFFER_SIZE).use { gzIn ->
            BufferedOutputStream(FileOutputStream(tmpFile), BUFFER_SIZE).use { out ->
              val buffer = ByteArray(BUFFER_SIZE)
              while (true) {
                val read = gzIn.read(buffer)
                if (read == -1) break
                out.write(buffer, 0, read)
                bytesWritten += read

                val now = System.currentTimeMillis()
                if (now - lastEmitMs >= PROGRESS_INTERVAL_MS) {
                  lastEmitMs = now
                  emitProgress(
                    srcPath = srcFile.absolutePath,
                    destPath = destFile.absolutePath,
                    bytesRead = countingIn.bytesRead,
                    bytesWritten = bytesWritten,
                    totalBytes = totalBytes
                  )
                }
              }
              out.flush()
            }
          }
          emitProgress(
            srcPath = srcFile.absolutePath,
            destPath = destFile.absolutePath,
            bytesRead = totalBytes,
            bytesWritten = bytesWritten,
            totalBytes = totalBytes
          )
        }

        if (destFile.exists()) {
          destFile.delete()
        }
        if (!tmpFile.renameTo(destFile)) {
          throw IllegalStateException("Failed to atomically move ${tmpFile.absolutePath} -> ${destFile.absolutePath}")
        }
        destFile.absolutePath
      } catch (t: Throwable) {
        if (tmpFile.exists()) tmpFile.delete()
        throw t
      }
    }

    AsyncFunction("unzipFile") { srcPath: String, destDir: String ->
      val srcFile = resolveFile(srcPath)
      val outDir = resolveFile(destDir)
      if (!srcFile.exists() || !srcFile.isFile) {
        throw IllegalArgumentException("Source zip file not found: ${srcFile.absolutePath}")
      }
      outDir.mkdirs()
      val canonicalDest = outDir.canonicalPath

      val totalBytes = srcFile.length().coerceAtLeast(1L)
      var bytesWritten = 0L
      var lastEmitMs = 0L

      FileInputStream(srcFile).use { rawIn ->
        val countingIn = CountingInputStream(BufferedInputStream(rawIn, BUFFER_SIZE))
        ZipInputStream(countingIn).use { zipIn ->
          val buffer = ByteArray(BUFFER_SIZE)
          while (true) {
            val entry = zipIn.nextEntry ?: break
            val target = File(outDir, entry.name)
            // Zip-slip path traversal guard
            val targetCanonical = target.canonicalPath
            if (!targetCanonical.startsWith(canonicalDest + File.separator) && targetCanonical != canonicalDest) {
              throw SecurityException("Blocked unsafe zip entry path: ${entry.name}")
            }

            if (entry.isDirectory) {
              target.mkdirs()
            } else {
              target.parentFile?.mkdirs()
              BufferedOutputStream(FileOutputStream(target), BUFFER_SIZE).use { out ->
                while (true) {
                  val read = zipIn.read(buffer)
                  if (read == -1) break
                  out.write(buffer, 0, read)
                  bytesWritten += read

                  val now = System.currentTimeMillis()
                  if (now - lastEmitMs >= PROGRESS_INTERVAL_MS) {
                    lastEmitMs = now
                    emitProgress(
                      srcPath = srcFile.absolutePath,
                      destPath = outDir.absolutePath,
                      bytesRead = countingIn.bytesRead,
                      bytesWritten = bytesWritten,
                      totalBytes = totalBytes
                    )
                  }
                }
                out.flush()
              }
            }
            zipIn.closeEntry()
          }
        }
      }

      emitProgress(
        srcPath = srcFile.absolutePath,
        destPath = outDir.absolutePath,
        bytesRead = totalBytes,
        bytesWritten = bytesWritten,
        totalBytes = totalBytes
      )
      outDir.absolutePath
    }

    AsyncFunction("sha256File") { filePath: String ->
      val file = resolveFile(filePath)
      if (!file.exists() || !file.isFile) {
        throw IllegalArgumentException("File not found for sha256: ${file.absolutePath}")
      }
      val digest = MessageDigest.getInstance("SHA-256")
      val buffer = ByteArray(BUFFER_SIZE)
      BufferedInputStream(FileInputStream(file), BUFFER_SIZE).use { input ->
        while (true) {
          val read = input.read(buffer)
          if (read == -1) break
          digest.update(buffer, 0, read)
        }
      }
      digest.digest().joinToString("") { "%02x".format(it) }
    }

    AsyncFunction("excludeFromBackup") { _: String ->
      // No-op on Android (iOS App Store Guideline 2.23 only)
      true
    }

    OnDestroy {
      synchronized(routerLock) {
        valhallaEngine?.close()
        valhallaEngine = null
        activeConfigPath = null
      }
    }
  }

  private fun emitProgress(
    srcPath: String,
    destPath: String,
    bytesRead: Long,
    bytesWritten: Long,
    totalBytes: Long
  ) {
    val progress = (bytesRead.toDouble() / totalBytes.toDouble()).coerceIn(0.0, 1.0)
    sendEvent(
      "onDecompressProgress",
      mapOf(
        "srcPath" to srcPath,
        "destPath" to destPath,
        "bytesRead" to bytesRead.toDouble(),
        "bytesWritten" to bytesWritten.toDouble(),
        "totalBytes" to totalBytes.toDouble(),
        "progress" to progress
      )
    )
  }

  private fun resolveFile(rawPath: String): File {
    val trimmed = rawPath.trim()
    return if (trimmed.startsWith("file://")) {
      val parsed = Uri.parse(trimmed).path
        ?: trimmed.removePrefix("file://")
      File(parsed)
    } else {
      File(trimmed)
    }
  }

  /**
   * Generates a complete, mobile-safe Valhalla JSON config based on `valhalla-mobile`'s
   * bundled `default.json`, pointing `mjolnir.tile_extract` to the local `valhalla_tiles.tar`
   * and stripping non-existent `/data/valhalla` paths so `tyr::actor_t` initializes cleanly.
   */
  private fun writeValhallaConfig(tarFile: File): File {
    val configFile = File(tarFile.parentFile, "valhalla.json")
    val defaultJsonText = javaClass.getResourceAsStream("/com/valhalla/valhalla/default.json")
      ?.bufferedReader(Charsets.UTF_8)
      ?.use { it.readText() }

    val root = if (!defaultJsonText.isNullOrBlank()) {
      JSONObject(defaultJsonText)
    } else {
      buildFallbackValhallaConfig()
    }

    val logging = (root.optJSONObject("logging") ?: JSONObject()).apply {
      put("type", "std_out")
      put("color", false)
      remove("file_name")
    }
    root.put("logging", logging)

    val mjolnir = (root.optJSONObject("mjolnir") ?: JSONObject()).apply {
      put("tile_extract", tarFile.absolutePath)
      put("max_cache_size", 100_000_000) // ~100 MB mmap tile cache cap for 4-6 GB Android devices
      remove("tile_dir")
      remove("traffic_extract")
      remove("admin")
      remove("landmarks")
      remove("timezone")
      remove("transit_dir")
      remove("transit_feeds_dir")
    }
    root.put("mjolnir", mjolnir)
    root.remove("additional_data")

    val loki = (root.optJSONObject("loki") ?: JSONObject()).apply {
      put("use_connectivity", true)
      put(
        "actions",
        JSONArray(listOf("locate", "route", "height", "sources_to_targets", "trace_route", "trace_attributes"))
      )
      val defaults = (optJSONObject("service_defaults") ?: JSONObject()).apply {
        put("radius", 50)
        put("minimum_reachability", 50)
        put("search_cutoff", 35000)
        put("node_snap_tolerance", 5)
        put("street_side_tolerance", 5)
        put("street_side_max_distance", 1000)
        put("heading_tolerance", 60)
      }
      put("service_defaults", defaults)
    }
    root.put("loki", loki)

    if (!root.has("odin")) {
      root.put(
        "odin",
        JSONObject().apply {
          put(
            "markup_formatter",
            JSONObject().apply {
              put("markup_enabled", false)
            }
          )
        }
      )
    }

    if (!root.has("service_limits")) {
      root.put("service_limits", buildDefaultServiceLimits())
    }

    configFile.writeText(root.toString(2))
    return configFile
  }

  private fun buildFallbackValhallaConfig(): JSONObject {
    return JSONObject().apply {
      put(
        "thor",
        JSONObject().apply {
          put("max_reserved_labels_count_astar", 2_000_000)
          put("max_reserved_labels_count_bidir_astar", 1_000_000)
        }
      )
      put(
        "odin",
        JSONObject().apply {
          put("markup_formatter", JSONObject().apply { put("markup_enabled", false) })
        }
      )
      put(
        "meili",
        JSONObject().apply {
          put(
            "default",
            JSONObject().apply {
              put("sigma_z", 4.07)
              put("gps_accuracy", 5.0)
              put("search_radius", 50.0)
              put("turn_penalty_factor", 200.0)
            }
          )
        }
      )
      put("service_limits", buildDefaultServiceLimits())
    }
  }

  private fun buildDefaultServiceLimits(): JSONObject {
    fun modeLimits(maxDist: Double, maxLocs: Int) = JSONObject().apply {
      put("max_distance", maxDist)
      put("max_locations", maxLocs)
      put("max_matrix_distance", 200_000.0)
      put("max_matrix_location_pairs", 2500)
    }
    return JSONObject().apply {
      put("auto", modeLimits(5_000_000.0, 20))
      put("pedestrian", modeLimits(250_000.0, 50))
      put("motor_scooter", modeLimits(500_000.0, 50))
      put("motorcycle", modeLimits(500_000.0, 50))
      put("bicycle", modeLimits(500_000.0, 50))
      put("max_alternates", 2)
      put("max_radius", 200)
      put("max_reachability", 100)
      put("allow_hard_exclusions", false)
    }
  }

  private class CountingInputStream(input: InputStream) : FilterInputStream(input) {
    var bytesRead: Long = 0L
      private set

    override fun read(): Int {
      val b = super.read()
      if (b != -1) bytesRead += 1
      return b
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
      val count = super.read(b, off, len)
      if (count > 0) bytesRead += count
      return count
    }
  }
}
