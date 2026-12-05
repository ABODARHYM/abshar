package com.absherbi.nativepush;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.unifiedpush.android.connector.UnifiedPush;

import static org.unifiedpush.android.connector.ConstantsKt.INSTANCE_DEFAULT;

@CapacitorPlugin(
    name = "AbsherPush",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class AbsherPushPlugin extends Plugin {
    private android.content.SharedPreferences prefs() {
        return getContext().getSharedPreferences(AbsherPushService.PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        boolean permissionGranted = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        if (permissionGranted) {
            JSObject result = new JSObject();
            result.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult");
    }

    @PermissionCallback
    public void notificationPermissionResult(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("notifications") == PermissionState.GRANTED &&
            NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void register(PluginCall call) {
        String vapid = call.getString("vapid");
        if (vapid == null || vapid.trim().isEmpty()) {
            call.reject("Missing VAPID public key");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            call.reject("Notification permission is required");
            return;
        }
        if (getActivity() == null) {
            call.reject("App activity is unavailable");
            return;
        }
        call.setKeepAlive(true);
        getBridge().saveCall(call);
        try {
            UnifiedPush.tryUseCurrentOrDefaultDistributor(getActivity(), selected -> {
                call.setKeepAlive(false);
                if (!Boolean.TRUE.equals(selected)) {
                    call.reject("لم يتم العثور على موزّع إشعارات متوافق. ثبّت تطبيق UnifiedPush Distributor ثم أعد المحاولة.");
                } else {
                    try {
                        UnifiedPush.register(getContext(), INSTANCE_DEFAULT, "ABSHER BI notifications", vapid);
                        JSObject result = new JSObject();
                        result.put("status", "registration_requested");
                        call.resolve(result);
                    } catch (Exception error) {
                        call.reject("UnifiedPush registration failed");
                    }
                }
                return kotlin.Unit.INSTANCE;
            });
        } catch (Exception error) {
            call.setKeepAlive(false);
            call.reject("Unable to open UnifiedPush distributor selection");
        }
    }

    @PluginMethod
    public void refreshRegistration(PluginCall call) {
        String vapid = call.getString("vapid");
        if (vapid == null || vapid.trim().isEmpty()) {
            call.reject("Missing VAPID public key");
            return;
        }
        if (getActivity() == null) {
            call.reject("App activity is unavailable");
            return;
        }
        call.setKeepAlive(true);
        getBridge().saveCall(call);
        try {
            UnifiedPush.tryUseCurrentOrDefaultDistributor(getActivity(), selected -> {
                call.setKeepAlive(false);
                if (!Boolean.TRUE.equals(selected)) {
                    call.reject("لم يتم العثور على موزّع إشعارات متوافق. ثبّت تطبيق UnifiedPush Distributor ثم أعد المحاولة.");
                } else {
                    try {
                        UnifiedPush.register(getContext(), INSTANCE_DEFAULT, "ABSHER BI notifications", vapid);
                        JSObject result = new JSObject();
                        result.put("status", "registration_refreshed");
                        call.resolve(result);
                    } catch (Exception error) {
                        call.reject("UnifiedPush re-registration failed");
                    }
                }
                return kotlin.Unit.INSTANCE;
            });
        } catch (Exception error) {
            call.setKeepAlive(false);
            call.reject("Unable to open UnifiedPush distributor selection");
        }
    }

    @PluginMethod
    public void pendingSubscription(PluginCall call) {
        android.content.SharedPreferences store = prefs();
        String endpoint = store.getString("pending_endpoint", null);
        String p256dh = store.getString("pending_p256dh", null);
        String auth = store.getString("pending_auth", null);
        JSObject result = new JSObject();
        if (endpoint != null && p256dh != null && auth != null) {
            JSObject keys = new JSObject();
            keys.put("p256dh", p256dh);
            keys.put("auth", auth);
            JSObject subscription = new JSObject();
            subscription.put("endpoint", endpoint);
            subscription.put("keys", keys);
            result.put("subscription", subscription);
        } else {
            result.put("subscription", (Object) null);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void activeSubscription(PluginCall call) {
        android.content.SharedPreferences store = prefs();
        String endpoint = store.getString("active_endpoint", null);
        String p256dh = store.getString("active_p256dh", null);
        String auth = store.getString("active_auth", null);
        JSObject result = new JSObject();
        if (endpoint != null && p256dh != null && auth != null) {
            JSObject keys = new JSObject();
            keys.put("p256dh", p256dh);
            keys.put("auth", auth);
            JSObject subscription = new JSObject();
            subscription.put("endpoint", endpoint);
            subscription.put("keys", keys);
            result.put("subscription", subscription);
        } else {
            result.put("subscription", (Object) null);
        }
        result.put("distributorReady", UnifiedPush.getAckDistributor(getContext()) != null);
        result.put("notificationsEnabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingSubscription(PluginCall call) {
        prefs().edit().remove("pending_endpoint").remove("pending_p256dh").remove("pending_auth").apply();
        call.resolve();
    }

    @PluginMethod
    public void unregister(PluginCall call) {
        try {
            UnifiedPush.unregister(getContext(), INSTANCE_DEFAULT);
            prefs().edit()
                .remove("pending_endpoint").remove("pending_p256dh").remove("pending_auth")
                .remove("active_endpoint").remove("active_p256dh").remove("active_auth")
                .apply();
            JSObject result = new JSObject();
            result.put("status", "unregistered");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Unable to unregister UnifiedPush");
        }
    }

    @PluginMethod
    public void startLocationTracking(PluginCall call) {
        String access = call.getString("accessToken");
        String refresh = call.getString("refreshToken");
        String apiBaseUrl = call.getString("apiBaseUrl");
        boolean hasLocation = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!hasLocation) {
            call.reject("يجب السماح بصلاحية الموقع أولاً");
            return;
        }
        if (access == null || access.isEmpty() || refresh == null || refresh.isEmpty() ||
            apiBaseUrl == null || !apiBaseUrl.startsWith("https://")) {
            call.reject("بيانات جلسة أو عنوان التطبيق غير صالح");
            return;
        }
        Intent service = new Intent(getContext(), AbsherLocationService.class);
        service.putExtra("accessToken", access);
        service.putExtra("refreshToken", refresh);
        service.putExtra("apiBaseUrl", apiBaseUrl);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(service);
            } else {
                getContext().startService(service);
            }
            JSObject result = new JSObject();
            result.put("started", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("تعذر تشغيل خدمة تتبع الموقع");
        }
    }

    @PluginMethod
    public void stopLocationTracking(PluginCall call) {
        getContext().getSharedPreferences("absher_driver_location", Context.MODE_PRIVATE)
            .edit().putBoolean("trackingEnabled", false).apply();
        getContext().stopService(new Intent(getContext(), AbsherLocationService.class));
        JSObject result = new JSObject();
        result.put("stopped", true);
        call.resolve(result);
    }

    @PluginMethod
    public void clearLocationSession(PluginCall call) {
        android.content.SharedPreferences store = getContext().getSharedPreferences("absher_driver_location", Context.MODE_PRIVATE);
        store.edit()
            .putBoolean("trackingEnabled", false)
            .remove("accessToken").remove("refreshToken").remove("apiBaseUrl")
            .remove("lastLatitude").remove("lastLongitude").remove("lastLocationTime")
            .apply();
        getContext().stopService(new Intent(getContext(), AbsherLocationService.class));
        JSObject result = new JSObject();
        result.put("cleared", true);
        call.resolve(result);
    }

    @PluginMethod
    public void getLocationAuth(PluginCall call) {
        android.content.SharedPreferences store = getContext().getSharedPreferences("absher_driver_location", Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        result.put("accessToken", store.getString("accessToken", ""));
        result.put("refreshToken", store.getString("refreshToken", ""));
        call.resolve(result);
    }

    @PluginMethod
    public void getLocationSnapshot(PluginCall call) {
        android.content.SharedPreferences store = getContext().getSharedPreferences("absher_driver_location", Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        String latitude = store.getString("lastLatitude", null);
        String longitude = store.getString("lastLongitude", null);
        if (latitude != null && longitude != null) {
            result.put("latitude", Double.parseDouble(latitude));
            result.put("longitude", Double.parseDouble(longitude));
            result.put("timestamp", store.getLong("lastLocationTime", 0L));
        }
        call.resolve(result);
    }

    @PluginMethod
    public void consumePendingRoute(PluginCall call) {
        String route = null;
        if (getActivity() != null && getActivity().getIntent() != null) {
            route = getActivity().getIntent().getStringExtra("absher_notification_route");
            getActivity().getIntent().removeExtra("absher_notification_route");
        }
        JSObject result = new JSObject();
        result.put("route", route);
        call.resolve(result);
    }
}
