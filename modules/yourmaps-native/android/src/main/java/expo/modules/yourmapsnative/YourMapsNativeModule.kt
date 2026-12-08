package expo.modules.yourmapsnative

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.lang.reflect.Method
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
  private var valhallaBridge: ValhallaAndroidBridge? = null

  override fun definition() = ModuleDefinition {
    Name("YourMapsNative")

    Events("onDecompressProgress")

    Function("isAvailable") {
      ValhallaAndroidBridge.isLibraryPresent()
    }

    AsyncFunction("initRouter") { tarPath: String ->
      val tarFile = resolveFile(tarPath)
      if (!tarFile.exists() || !tarFile.isFile) {
        throw IllegalArgumentException("Valhalla tile archive not found: ${tarFile.absolutePath}")
      }
      synchronized(routerLock) {
        val configFile = writeValhallaConfig(tarFile)
        val bridge = ValhallaAndroidBridge.create(configFile.absolutePath)
        valhallaBridge = bridge
        activeConfigPath = configFile.absolutePath
        true
      }
    }

    AsyncFunction("route") { requestJson: String ->
      synchronized(routerLock) {
        val bridge = valhallaBridge
          ?: throw IllegalStateException("Valhalla router is not initialized. Call initRouter(tarPath) first.")
        bridge.route(requestJson)
      }
    }

    AsyncFunction("traceRoute") { requestJson: String ->
      synchronized(routerLock) {
        val bridge = valhallaBridge
          ?: throw IllegalStateException("Valhalla router is not initialized. Call initRouter(tarPath) first.")
        bridge.traceRoute(requestJson)
      }
    }

    AsyncFunction("disposeRouter") {
      synchronized(routerLock) {
        valhallaBridge?.close()
        valhallaBridge = null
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
        valhallaBridge?.close()
        valhallaBridge = null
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
   * Generates a lightweight, mobile-safe Valhalla JSON config pointing `mjolnir.tile_extract`
   * to the downloaded `valhalla_tiles.tar` and capping tile cache memory for 4-6 GB Android devices.
   */
  private fun writeValhallaConfig(tarFile: File): File {
    val configFile = File(tarFile.parentFile, "valhalla.json")
    val mjolnir = JSONObject().apply {
      put("tile_extract", tarFile.absolutePath)
      put("max_cache_size", 100_000_000) // ~100 MB mmap tile cache cap
      put("logging", JSONObject().apply {
        put("type", "std_out")
        put("color", false)
      })
    }
    val loki = JSONObject().apply {
      put("use_connectivity", true)
      put("actions", org.json.JSONArray(listOf("route", "trace_route", "trace_attributes", "height", "sources_to_targets")))
      put("service_defaults", JSONObject().apply {
        put("radius", 50)
        put("minimum_reachability", 50)
        put("search_cutoff", 35000)
        put("node_snap_tolerance", 5)
        put("street_side_tolerance", 5)
        put("street_side_max_distance", 1000)
      })
    }
    val thor = JSONObject().apply {
      put("max_reserved_labels_count_astar", 2_000_000)
      put("max_reserved_labels_count_bidir_astar", 1_000_000)
      put("logging", JSONObject().apply { put("type", "std_out") })
    }
    val meili = JSONObject().apply {
      put("default", JSONObject().apply {
        put("sigma_z", 4.07)
        put("gps_accuracy", 5.0)
        put("search_radius", 50.0)
        put("turn_penalty_factor", 200.0)
      })
    }
    val root = JSONObject().apply {
      put("mjolnir", mjolnir)
      put("loki", loki)
      put("thor", thor)
      put("meili", meili)
    }
    configFile.writeText(root.toString(2))
    return configFile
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

  /**
   * Thin runtime bridge over `io.github.rallista:valhalla-mobile:0.6.4` JNI classes
   * (`com.valhalla.valhalla.ValhallaKotlin` / `ValhallaActor`).
   * Keeps the Gradle build resilient across 0.6.x minor signature updates while invoking
   * the compiled native C++ `libvalhalla` engine directly on-device.
   */
  private class ValhallaAndroidBridge private constructor(
    private val configPath: String,
    private val targetInstance: Any?,
    private val routeMethod: Method,
    private val traceRouteMethod: Method?
  ) {
    fun route(requestJson: String): String {
      return invokeValhallaMethod(routeMethod, requestJson)
    }

    fun traceRoute(requestJson: String): String {
      val method = traceRouteMethod
        ?: throw UnsupportedOperationException("traceRoute is not exposed by the installed valhalla-mobile JNI class.")
      return invokeValhallaMethod(method, requestJson)
    }

    fun close() {
      // ValhallaKotlin manages native actor lifecycle per configPath; clear reference.
    }

    private fun invokeValhallaMethod(method: Method, requestJson: String): String {
      val result = when (method.parameterCount) {
        1 -> method.invoke(targetInstance, requestJson)
        2 -> method.invoke(targetInstance, requestJson, configPath)
        else -> throw IllegalStateException("Unexpected Valhalla JNI method signature: ${method.name}")
      }
      return result?.toString()
        ?: throw IllegalStateException("Valhalla returned null response for ${method.name}")
    }

    companion object {
      private val CANDIDATE_CLASSES = listOf(
        "com.valhalla.valhalla.ValhallaKotlin",
        "com.valhalla.valhalla.ValhallaActor",
        "com.valhalla.valhalla.Valhalla"
      )

      fun isLibraryPresent(): Boolean {
        return findValhallaClass() != null
      }

      private fun findValhallaClass(): Class<*>? {
        for (name in CANDIDATE_CLASSES) {
          try {
            return Class.forName(name)
          } catch (_: ClassNotFoundException) {
            // Try next candidate
          }
        }
        return null
      }

      fun create(configPath: String): ValhallaAndroidBridge {
        val clazz = findValhallaClass()
          ?: throw IllegalStateException(
            "io.github.rallista:valhalla-mobile is not linked in this Android build."
          )

        // Instantiate either with (String configPath) or no-arg constructor (or object INSTANCE)
        val instance: Any? = try {
          clazz.getDeclaredField("INSTANCE").apply { isAccessible = true }.get(null)
        } catch (_: Throwable) {
          try {
            clazz.getConstructor(String::class.java).newInstance(configPath)
          } catch (_: Throwable) {
            try {
              clazz.getDeclaredConstructor().apply { isAccessible = true }.newInstance()
            } catch (_: Throwable) {
              null
            }
          }
        }

        val routeMethod = findStringMethod(clazz, listOf("route", "rawRoute"))
          ?: throw IllegalStateException("Could not resolve route() JNI method on ${clazz.name}")
        val traceMethod = findStringMethod(clazz, listOf("traceRoute", "trace_route", "rawTraceRoute"))

        return ValhallaAndroidBridge(configPath, instance, routeMethod, traceMethod)
      }

      private fun findStringMethod(clazz: Class<*>, names: List<String>): Method? {
        val methods = clazz.methods + clazz.declaredMethods
        for (name in names) {
          // Prefer (String, String) -> String (requestJson, configPath), then (String) -> String
          val twoArg = methods.firstOrNull { m ->
            m.name == name &&
              m.parameterTypes.size == 2 &&
              m.parameterTypes[0] == String::class.java &&
              m.parameterTypes[1] == String::class.java
          }
          if (twoArg != null) {
            twoArg.isAccessible = true
            return twoArg
          }
          val oneArg = methods.firstOrNull { m ->
            m.name == name &&
              m.parameterTypes.size == 1 &&
              m.parameterTypes[0] == String::class.java
          }
          if (oneArg != null) {
            oneArg.isAccessible = true
            return oneArg
          }
        }
        return null
      }
    }
  }
}
