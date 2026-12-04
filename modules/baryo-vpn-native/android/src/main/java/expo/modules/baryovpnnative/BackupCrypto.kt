package expo.modules.baryovpnnative

import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

internal object BackupCrypto {
  private const val VERSION = "BARYO-BACKUP-1"
  private const val ITERATIONS = 120_000
  private const val KEY_BITS = 256
  private val random = SecureRandom()

  fun encrypt(plaintext: String, password: String): String {
    require(password.length >= 8) { "Backup password must contain at least 8 characters." }
    val salt = ByteArray(16).also(random::nextBytes)
    val iv = ByteArray(12).also(random::nextBytes)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(password, salt), GCMParameterSpec(128, iv))
    val ciphertext = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
    return listOf(VERSION, b64(salt), b64(iv), b64(ciphertext)).joinToString(".")
  }

  fun decrypt(encoded: String, password: String): String {
    require(password.length >= 8) { "Backup password must contain at least 8 characters." }
    val parts = encoded.split('.', limit = 4)
    require(parts.size == 4 && parts[0] == VERSION) { "Unsupported or invalid Baryo backup file." }
    val salt = Base64.decode(parts[1], Base64.NO_WRAP)
    val iv = Base64.decode(parts[2], Base64.NO_WRAP)
    val ciphertext = Base64.decode(parts[3], Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(password, salt), GCMParameterSpec(128, iv))
    return String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8)
  }

  private fun key(password: String, salt: ByteArray): SecretKeySpec {
    val spec = PBEKeySpec(password.toCharArray(), salt, ITERATIONS, KEY_BITS)
    val bytes = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    return SecretKeySpec(bytes, "AES")
  }

  private fun b64(value: ByteArray) = Base64.encodeToString(value, Base64.NO_WRAP)
}
