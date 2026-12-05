package com.absherbi.nativepush

import android.Manifest
import android.content.Context
import android.os.Build
import androidx.core.content.ContextCompat
import android.content.pm.PackageManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush

@CapacitorPlugin(
    name = "AbsherPush",
    permissions = [
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])
    ]
)
class AbsherPushPlugin : Plugin() {
    private fun prefs() = context.getSharedPreferences(AbsherPushService.PREFS, Context.MODE_PRIVATE)

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33) {
            call.resolve(JSObject().apply { put("granted", true) })
            return
        }
        if (getPermissionState("notifications") == com.getcapacitor.PermissionState.GRANTED) {
            call.resolve(JSObject().apply { put("granted", true) })
        } else {
            requestPermissionForAlias("notifications", call, "notificationPermissionResult")
        }
    }

    @PermissionCallback
    private fun notificationPermissionResult(call: PluginCall) {
        val granted = getPermissionState("notifications") == com.getcapacitor.PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun register(call: PluginCall) {
        val vapid = call.getString("vapid")?.trim()
        if (vapid.isNullOrEmpty()) {
            call.reject("Missing VAPID public key")
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            call.reject("Notification permission is required")
            return
        }
        val hostActivity = activity
        if (hostActivity == null) {
            call.reject("App activity is unavailable")
            return
        }
        try {
            UnifiedPush.tryUseCurrentOrDefaultDistributor(hostActivity) { selected ->
                if (!selected) {
                    call.reject("No compatible UnifiedPush distributor was selected")
                } else {
                    try {
                        UnifiedPush.register(
                            context,
                            messageForDistributor = "ABSHER BI notifications",
                            vapid = vapid
                        )
                        call.resolve(JSObject().apply { put("status", "registration_requested") })
                    } catch (error: Exception) {
                        call.reject("UnifiedPush registration failed")
                    }
                }
            }
        } catch (error: Exception) {
            call.reject("Unable to open UnifiedPush distributor selection")
        }
    }

    @PluginMethod
    fun pendingSubscription(call: PluginCall) {
        val result = JSObject()
        val endpoint = prefs().getString("pending_endpoint", null)
        val p256dh = prefs().getString("pending_p256dh", null)
        val auth = prefs().getString("pending_auth", null)
        if (!endpoint.isNullOrBlank() && !p256dh.isNullOrBlank() && !auth.isNullOrBlank()) {
            val keys = JSObject().apply { put("p256dh", p256dh); put("auth", auth) }
            val subscription = JSObject().apply { put("endpoint", endpoint); put("keys", keys) }
            result.put("subscription", subscription)
        } else {
            result.put("subscription", null)
        }
        call.resolve(result)
    }

    @PluginMethod
    fun activeSubscription(call: PluginCall) {
        val store = prefs()
        val endpoint = store.getString("active_endpoint", null)
        val p256dh = store.getString("active_p256dh", null)
        val auth = store.getString("active_auth", null)
        val result = JSObject()
        if (!endpoint.isNullOrBlank() && !p256dh.isNullOrBlank() && !auth.isNullOrBlank()) {
            val keys = JSObject().apply { put("p256dh", p256dh); put("auth", auth) }
            val subscription = JSObject().apply { put("endpoint", endpoint); put("keys", keys) }
            result.put("subscription", subscription)
        } else {
            result.put("subscription", null)
        }
        call.resolve(result)
    }

    @PluginMethod
    fun clearPendingSubscription(call: PluginCall) {
        prefs().edit()
            .remove("pending_endpoint")
            .remove("pending_p256dh")
            .remove("pending_auth")
            .apply()
        call.resolve()
    }

    @PluginMethod
    fun unregister(call: PluginCall) {
        try {
            UnifiedPush.unregister(context)
            prefs().edit()
                .remove("pending_endpoint")
                .remove("pending_p256dh")
                .remove("pending_auth")
                .remove("active_endpoint")
                .remove("active_p256dh")
                .remove("active_auth")
                .apply()
            call.resolve(JSObject().apply { put("status", "unregistered") })
        } catch (error: Exception) {
            call.reject("Unable to unregister UnifiedPush")
        }
    }

    @PluginMethod
    fun consumePendingRoute(call: PluginCall) {
        val route = prefs().getString("pending_route", null)
        prefs().edit().remove("pending_route").apply()
        call.resolve(JSObject().apply { put("route", route) })
    }
}
