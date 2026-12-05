package com.absherbi.nativepush

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

class AbsherPushService : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        val keys = endpoint.pubKeySet ?: return
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("pending_endpoint", endpoint.url)
            .putString("pending_p256dh", keys.pubKey)
            .putString("pending_auth", keys.auth)
            .putString("active_endpoint", endpoint.url)
            .putString("active_p256dh", keys.pubKey)
            .putString("active_auth", keys.auth)
            .remove("registration_error")
            .apply()
    }

    override fun onMessage(message: PushMessage, instance: String) {
        if (!message.decrypted) return
        val payload = try {
            JSONObject(message.content.toString(Charsets.UTF_8))
        } catch (_: Exception) {
            return
        }
        val title = payload.optString("title", "ABSHER BI").take(120)
        val body = payload.optString("body", "لديك إشعار جديد").take(500)
        val route = payload.optString("actionUrl", "/").let {
            if (it.startsWith("/") && !it.startsWith("//")) it else "/"
        }
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("pending_route", route)
            .apply()

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "إشعارات أبشر بي", NotificationManager.IMPORTANCE_HIGH)
            )
        }
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return
        launchIntent.putExtra("absher_notification_route", route)
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pendingIntent = PendingIntent.getActivity(
            this,
            route.hashCode(),
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        val notification = builder
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setPriority(Notification.PRIORITY_HIGH)
            .build()
        manager.notify((System.currentTimeMillis() and 0x7fffffff).toInt(), notification)
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) {
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("registration_error", reason.name)
            .apply()
    }

    override fun onUnregistered(instance: String) {
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .remove("pending_endpoint")
            .remove("pending_p256dh")
            .remove("pending_auth")
            .remove("active_endpoint")
            .remove("active_p256dh")
            .remove("active_auth")
            .apply()
    }

    companion object {
        const val PREFS = "absher_unifiedpush"
        private const val CHANNEL_ID = "absher-bi-orders"
    }
}
