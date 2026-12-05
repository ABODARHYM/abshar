package com.absherbi.nativepush;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class AbsherLocationService extends Service implements LocationListener {
    private static final String CHANNEL_ID = "absher_driver_location";
    private static final int NOTIFICATION_ID = 7301;
    private static final String PREFS = "absher_driver_location";
    private static final String TAG = "AbsherLocation";
    private static final long HEARTBEAT_MS = 60_000L;
    private static final long MAX_LOCATION_AGE_MS = 120_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private LocationManager locationManager;
    private Location lastLocation;
    private boolean updatesRequested = false;

    private final Runnable heartbeat = new Runnable() {
        @Override public void run() {
            Location location = lastLocation;
            if (location != null && System.currentTimeMillis() - location.getTime() <= MAX_LOCATION_AGE_MS) {
                sendLocation(location);
            }
            handler.postDelayed(this, HEARTBEAT_MS);
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(LOCATION_SERVICE);
        createNotificationChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String access = intent.getStringExtra("accessToken");
            String refresh = intent.getStringExtra("refreshToken");
            String base = intent.getStringExtra("apiBaseUrl");
            if (access != null && !access.isEmpty()) prefs().edit().putString("accessToken", access).apply();
            if (refresh != null && !refresh.isEmpty()) prefs().edit().putString("refreshToken", refresh).apply();
            if (base != null && !base.isEmpty()) prefs().edit().putString("apiBaseUrl", base).apply();
            prefs().edit().putBoolean("trackingEnabled", true).apply();
        }

        if (!prefs().getBoolean("trackingEnabled", false)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        startForeground(NOTIFICATION_ID, buildNotification());
        beginLocationUpdates();
        handler.removeCallbacks(heartbeat);
        handler.post(heartbeat);
        return START_STICKY;
    }

    private void beginLocationUpdates() {
        if (updatesRequested) return;
        boolean fineGranted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        boolean coarseGranted = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
        if (!fineGranted && !coarseGranted) {
            updateNotification("يرجى السماح بالوصول إلى الموقع");
            return;
        }
        try {
            if (fineGranted && locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 30_000L, 0f, this, Looper.getMainLooper());
                Location last = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (last != null) {
                    long ageMs = System.currentTimeMillis() - last.getTime();
                    if (ageMs >= 0 && ageMs <= 90_000L) onLocationChanged(last);
                }
                updatesRequested = true;
            } else {
                updateNotification("جارٍ استخدام تحديد الموقع عبر الشبكة؛ فعّل GPS لدقة أعلى");
                locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 30_000L, 0f, this, Looper.getMainLooper());
                updatesRequested = true;
            }
        } catch (SecurityException error) {
            updateNotification("إذن الموقع غير متاح");
        } catch (Exception error) {
            Log.w(TAG, "Unable to request location updates", error);
        }
    }

    @Override public void onLocationChanged(Location location) {
        if (location == null) return;
        lastLocation = new Location(location);
        prefs().edit()
            .putString("lastLatitude", String.valueOf(location.getLatitude()))
            .putString("lastLongitude", String.valueOf(location.getLongitude()))
            .putLong("lastLocationTime", location.getTime())
            .apply();
        updateNotification("موقعك قيد التحديث تلقائيًا");
        sendLocation(lastLocation);
    }

    private void sendLocation(Location location) {
        final double lat = location.getLatitude();
        final double lng = location.getLongitude();
        network.execute(() -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("latitude", Math.round(lat * 1_000_000d) / 1_000_000d);
                payload.put("longitude", Math.round(lng * 1_000_000d) / 1_000_000d);
                int status = postJson(endpoint("/api/v1/driver/location"), payload, prefs().getString("accessToken", ""));
                if (status == 401) {
                    if (refreshAccessToken()) {
                        postJson(endpoint("/api/v1/driver/location"), payload, prefs().getString("accessToken", ""));
                    } else {
                        updateNotification("انتهت الجلسة؛ افتح التطبيق لتسجيل الدخول");
                    }
                }
            } catch (Exception error) {
                Log.w(TAG, "Location upload failed; next heartbeat will retry");
            }
        });
    }

    private boolean refreshAccessToken() {
        try {
            JSONObject body = new JSONObject();
            body.put("refreshToken", prefs().getString("refreshToken", ""));
            HttpURLConnection connection = (HttpURLConnection) new URL(endpoint("/api/v1/auth/refresh")).openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(15_000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) return false;
            JSONObject response = new JSONObject(readResponse(connection));
            JSONObject tokens = response.optJSONObject("tokens");
            if (tokens == null) return false;
            String access = tokens.optString("accessToken", "");
            String refresh = tokens.optString("refreshToken", "");
            if (access.isEmpty()) return false;
            android.content.SharedPreferences.Editor editor = prefs().edit().putString("accessToken", access);
            if (!refresh.isEmpty()) editor.putString("refreshToken", refresh);
            editor.apply();
            return true;
        } catch (Exception error) {
            Log.w(TAG, "Token refresh failed");
            return false;
        }
    }

    private int postJson(String url, JSONObject payload, String token) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setRequestMethod("POST");
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(15_000);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json");
        if (token != null && !token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
        try (OutputStream output = connection.getOutputStream()) {
            output.write(payload.toString().getBytes(StandardCharsets.UTF_8));
        }
        int status = connection.getResponseCode();
        connection.disconnect();
        return status;
    }

    private String readResponse(HttpURLConnection connection) throws Exception {
        InputStream stream = connection.getInputStream();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            StringBuilder result = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) result.append(line);
            return result.toString();
        } finally {
            connection.disconnect();
        }
    }

    private String endpoint(String path) {
        String base = prefs().getString("apiBaseUrl", "");
        return base.replaceAll("/+$", "") + path;
    }

    private android.content.SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private Notification buildNotification() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pending = launch == null ? null : PendingIntent.getActivity(
            this, 7301, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_absher)
            .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
            .setColor(Color.rgb(245, 158, 11))
            .setSubText("أبشر بي")
            .setContentTitle("أبشر بي — تتبع موقع المندوب")
            .setContentText("موقعك يتحدث تلقائيًا أثناء الاتصال")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW);
        if (pending != null) builder.setContentIntent(pending);
        return builder.build();
    }

    private void updateNotification(String message) {
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_absher)
            .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
            .setColor(Color.rgb(245, 158, 11))
            .setSubText("أبشر بي")
            .setContentTitle("أبشر بي — تتبع موقع المندوب")
            .setContentText(message)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        manager.notify(NOTIFICATION_ID, notification);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "تتبع موقع المندوب", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("إشعار دائم أثناء عمل المندوب وتحديث موقعه");
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(channel);
        }
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        // Keep the foreground location service alive when the WebView task is dismissed.
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy() {
        handler.removeCallbacks(heartbeat);
        if (locationManager != null && updatesRequested) {
            try { locationManager.removeUpdates(this); } catch (Exception ignored) {}
        }
        network.shutdown();
        super.onDestroy();
    }

    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {
        updateNotification("GPS متوقف؛ فعّل خدمة الموقع");
    }
    @Override public void onStatusChanged(String provider, int status, android.os.Bundle extras) {}

    @Override public IBinder onBind(Intent intent) { return null; }
}
