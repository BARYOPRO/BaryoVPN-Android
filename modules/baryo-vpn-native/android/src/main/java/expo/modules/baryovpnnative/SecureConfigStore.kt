package expo.modules.baryovpnnative

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class SecureConfigStore(context: Context) {
  private val preferences = context.getSharedPreferences("baryo.vpn.encrypted", Context.MODE_PRIVATE)
  @Volatile private var cachedKey: SecretKey? = null

  fun put(name: String, plaintext: String) {
    try {
      check(preferences.edit().putString(name, encrypt(plaintext)).commit()) {
        "Encrypted value could not be committed."
      }
    } catch (error: Exception) {
      Log.e(TAG, "Encrypted storage write failed for a protected value", error)
      throw IllegalStateException(
        "Android secure storage is unavailable. Your profile was not saved.",
        error,
      )
    }
  }

  /** Encrypt every value independently, then persist the completed batch atomically. */
  fun putBatch(entries: List<Pair<String, String>>) {
    try {
      val editor = preferences.edit()
      entries.forEach { (name, plaintext) ->
        editor.putString(name, encrypt(plaintext))
      }
      check(editor.commit()) { "Encrypted profile batch could not be committed." }
    } catch (error: Exception) {
      Log.e(TAG, "Encrypted storage batch write failed", error)
      throw IllegalStateException(
        "Android secure storage is unavailable. Your profiles were not saved.",
        error,
      )
    }
  }

  fun get(name: String): String? {
    val encoded = preferences.getString(name, null) ?: return null
    return try {
      val pieces = encoded.split(".", limit = 2)
      if (pieces.size != 2) return null
      val iv = Base64.decode(pieces[0], Base64.NO_WRAP)
      val cipherText = Base64.decode(pieces[1], Base64.NO_WRAP)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
      String(cipher.doFinal(cipherText), StandardCharsets.UTF_8)
    } catch (error: Exception) {
      // Do not silently turn a broken/invalidated Keystore key into a missing
      // profile. The JS API is nullable for absent values, while this log
      // leaves an actionable breadcrumb for OEM-specific storage failures.
      Log.w(TAG, "Encrypted storage read failed for a protected value", error)
      null
    }
  }

  fun delete(name: String) {
    try {
      check(preferences.edit().remove(name).commit()) { "Encrypted value could not be removed." }
    } catch (error: Exception) {
      Log.e(TAG, "Encrypted storage delete failed", error)
      throw IllegalStateException("Android secure storage is unavailable.", error)
    }
  }

  private fun encrypt(plaintext: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    // Android Keystore keys require randomized encryption. Let the provider generate the GCM IV,
    // then persist that generated IV alongside ciphertext for the corresponding decrypt call.
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val encrypted = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
    return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + "." +
      Base64.encodeToString(encrypted, Base64.NO_WRAP)
  }

  private fun key(): SecretKey {
    cachedKey?.let { return it }
    synchronized(this) {
      cachedKey?.let { return it }
      val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
      if (existing != null) {
        cachedKey = existing
        return existing
      }
      val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
      generator.init(
        KeyGenParameterSpec.Builder(
          KEY_ALIAS,
          KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .build(),
      )
      return generator.generateKey().also { cachedKey = it }
    }
  }

  companion object {
    private const val KEY_ALIAS = "baryo-vpn-aes-gcm-v1"
    private const val TAG = "BaryoSecureStore"
  }
}
