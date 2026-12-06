package com.absherbi.nativepush;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.pm.PackageManager;
import androidx.core.app.NotificationManagerCompat;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Build;

import org.json.JSONObject;
import org.unifiedpush.android.connector.FailedReason;
import org.unifiedpush.android.connector.PushService;
import org.unifiedpush.android.connector.data.PushEndpoint;
import org.unifiedpush.android.connector.data.PushMessage;

import java.nio.charset.StandardCharsets;

public class AbsherPushService extends PushService {
    public static final String PREFS = "absher_unifiedpush";
    private static final String CHANNEL_ID = "absher-bi-orders";

    @Override
    public void onNewEndpoint(PushEndpoint endpoint, String instance) {
        if (endpoint.getPubKeySet() == null) return;
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("pending_endpoint", endpoint.getUrl())
            .putString("pending_p256dh", endpoint.getPubKeySet().getPubKey())
            .putString("pending_auth", endpoint.getPubKeySet().getAuth())
            .putString("active_endpoint", endpoint.getUrl())
            .putString("active_p256dh", endpoint.getPubKeySet().getPubKey())
            .putString("active_auth", endpoint.getPubKeySet().getAuth())
            .remove("registration_error")
            .apply();
    }

    @Override
    public void onMessage(PushMessage message, String instance) {
        if (!message.getDecrypted()) return;
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        final JSONObject payload;
        try {
            payload = new JSONObject(new String(message.getContent(), StandardCharsets.UTF_8));
        } catch (Exception error) {
            return;
        }

        String title = payload.optString("title", "ABSHER BI");
        String body = payload.optString("body", "لديك إشعار جديد");
        if (title.length() > 120) title = title.substring(0, 120);
        if (body.length() > 500) body = body.substring(0, 500);
        String route = payload.optString("actionUrl", "/");
        if (!route.startsWith("/") || route.startsWith("//")) route = "/";

        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_ID, "إشعارات أبشر بي", NotificationManager.IMPORTANCE_HIGH
            ));
        }

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launchIntent == null) return;
        launchIntent.putExtra("absher_notification_route", route);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this, route.hashCode(), launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);
        Notification notification = builder
            .setSmallIcon(R.drawable.ic_stat_absher)
            .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
            .setColor(Color.rgb(245, 158, 11))
            .setSubText("أبشر بي")
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setPriority(Notification.PRIORITY_HIGH)
            .build();
        manager.notify((int) (System.currentTimeMillis() & 0x7fffffff), notification);
    }

    @Override
    public void onRegistrationFailed(FailedReason reason, String instance) {
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("registration_error", reason.name()).apply();
    }

    @Override
    public void onUnregistered(String instance) {
        getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .remove("pending_endpoint").remove("pending_p256dh").remove("pending_auth")
            .remove("active_endpoint").remove("active_p256dh").remove("active_auth")
            .apply();
    }
}
