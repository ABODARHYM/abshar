import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve('android');
const appDir = path.join(androidRoot, 'app');

const manifestPath = path.join(appDir, 'src/main/AndroidManifest.xml');
const gradlePath = path.join(appDir, 'build.gradle');
const nativeDir = path.resolve('native');
const appId = process.env.APP_ID;

if (!appId || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(appId)) {
  throw new Error('APP_ID is missing or invalid');
}
if (!fs.existsSync(manifestPath) || !fs.existsSync(gradlePath)) {
  throw new Error('Capacitor Android project was not generated');
}

const drawableDir = path.join(appDir, 'src/main/res/drawable');
fs.mkdirSync(drawableDir, { recursive: true });
const role = appId.endsWith('.customer') ? 'customer'
  : appId.endsWith('.store') ? 'store'
  : appId.endsWith('.driver') ? 'driver'
  : appId.endsWith('.admin') ? 'admin' : 'default';
const roleIcon = {
  customer: 'M256 80 A72 72 0 1 0 256 224 A72 72 0 1 0 256 80 M112 432 C112 338 176 280 256 280 C336 280 400 338 400 432 L112 432 Z',
  store: 'M88 184 L128 80 L384 80 L424 184 Z M112 208 L400 208 L400 432 L112 432 Z M208 272 L304 272 L304 432 L208 432 Z M152 240 L184 240 L184 280 L152 280 Z M328 240 L360 240 L360 280 L328 280 Z',
  driver: 'M104 336 A56 56 0 1 0 216 336 A56 56 0 1 0 104 336 M296 336 A56 56 0 1 0 408 336 A56 56 0 1 0 296 336 M160 312 L224 216 L312 216 L360 312 L328 312 L296 256 L240 256 L200 312 Z M224 216 L200 160 L232 160 L256 200 L312 200 L336 176 L368 176 L328 240 L224 240 Z M256 144 C256 104 288 80 328 80 C360 80 384 104 392 136 L360 144 C352 120 344 112 328 112 C304 112 288 128 288 144 Z',
  admin: 'M256 64 L416 128 L400 272 C384 352 328 408 256 448 C184 408 128 352 112 272 L96 128 Z M208 248 L240 280 L320 192 L352 224 L240 344 L176 280 Z',
  default: 'M256 64 L416 128 L400 272 C384 352 328 408 256 448 C184 408 128 352 112 272 L96 128 Z'
}[role];
const smallIcon = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="512" android:viewportHeight="512">
    <path android:fillColor="#FFFFFFFF" android:pathData="${roleIcon}" />
</vector>`;
fs.writeFileSync(path.join(drawableDir, 'ic_stat_absher.xml'), smallIcon);


const packagePath = appId.replaceAll('.', '/');
const javaDir = path.join(appDir, 'src/main/java', packagePath);
fs.mkdirSync(javaDir, { recursive: true });
for (const name of ['AbsherPushPlugin.java', 'AbsherPushService.java', 'AbsherRaiseService.java', 'AbsherLocationService.java']) {
  const source = fs.readFileSync(path.join(nativeDir, name), 'utf8')
    .replace(/^package com\.absherbi\.nativepush;$/m, `package ${appId};`);
  if (!source.startsWith(`package ${appId};`)) {
    throw new Error(`Native source package was not rewritten: ${name}`);
  }
  fs.writeFileSync(path.join(javaDir, name), source);
}

let gradle = fs.readFileSync(gradlePath, 'utf8');
for (const dependency of [
  "implementation 'org.unifiedpush.android:connector:3.3.5'",
  // Uses the app's existing VAPID Web Push sender as an embedded FCM fallback.
  "implementation 'org.unifiedpush.android:embedded-fcm-distributor:3.1.0'",
]) {
  const coordinate = dependency.match(/'([^']+)'/)?.[1];
  if (coordinate && !gradle.includes(coordinate)) {
    if (!/dependencies\s*\{/.test(gradle)) {
      throw new Error('Gradle dependencies block was not found');
    }
    gradle = gradle.replace(/dependencies\s*\{/, match => `${match}\n    ${dependency}`);
  }
}
fs.writeFileSync(gradlePath, gradle);

let manifest = fs.readFileSync(manifestPath, 'utf8');
if (appId === 'com.absherbi.driver') {
  for (const permission of [
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_LOCATION',
  ]) {
    if (!manifest.includes(permission)) {
      manifest = manifest.replace('<application', `    <uses-permission android:name="${permission}" />
  
      <application`);
    }
  }
}


if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
  manifest = manifest.replace('<application', `    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application`);
}
if (/android:allowBackup\s*=\s*"[^"]*"/.test(manifest)) {
  manifest = manifest.replace(/android:allowBackup\s*=\s*"[^"]*"/, 'android:allowBackup="false"');
} else {
  manifest = manifest.replace(/<application\b/, '<application android:allowBackup="false"');
}
if (!manifest.includes('.AbsherRaiseService')) {
  manifest = manifest.replace('</application>', `        <service
            android:name=".AbsherRaiseService"
            android:exported="true">
            <intent-filter>
                <action android:name="org.unifiedpush.android.connector.RAISE_TO_FOREGROUND" />
            </intent-filter>
        </service>
    </application>`);
}
if (appId === 'com.absherbi.driver' && !manifest.includes('.AbsherLocationService')) {
  manifest = manifest.replace('</application>', `        <service
            android:name=".AbsherLocationService"
            android:exported="false"
            android:foregroundServiceType="location" />
    </application>`);
}
if (!manifest.includes('.AbsherPushService')) {
  manifest = manifest.replace('</application>', `        <service
            android:name=".AbsherPushService"
            android:exported="false">
            <intent-filter>
                <action android:name="org.unifiedpush.android.connector.PUSH_EVENT" />
            </intent-filter>
        </service>
    </application>`);
}
fs.writeFileSync(manifestPath, manifest);

const mainActivity = path.join(javaDir, 'MainActivity.java');
const activityPath = mainActivity;
if (!fs.existsSync(activityPath)) {
  throw new Error('Capacitor MainActivity source was not found');
}
if (activityPath.endsWith('.java')) {
  let source = fs.readFileSync(activityPath, 'utf8');
  if (!source.includes('AbsherPushPlugin.class')) {
    source = source.replace(/import com\.getcapacitor\.BridgeActivity;/,
      `import com.getcapacitor.BridgeActivity;\nimport ${appId}.AbsherPushPlugin;\nimport android.os.Bundle;\nimport android.content.Intent;\nimport android.os.Handler;\nimport android.os.Looper;\nimport android.webkit.WebView;`);
    source = source.replace(/extends BridgeActivity\s*\{/, `extends BridgeActivity {
    private final Handler absherRecoveryHandler = new Handler(Looper.getMainLooper());
    private int absherRecoveryChecks = 0;
    private final Runnable absherRecoveryCheck = new Runnable() {
        @Override public void run() {
            if (absherRecoveryChecks++ >= 60) {
                absherRecoveryHandler.removeCallbacks(this);
                return;
            }
            if (getBridge() == null || getBridge().getWebView() == null) {
                absherRecoveryHandler.postDelayed(this, 1000);
                return;
            }
            WebView webView = getBridge().getWebView();
            webView.evaluateJavascript(
                "(function(){var t=(document.body&&document.body.innerText)||'';if(document.title==='ABSHER_RECOVERY')return 'OVERLAY';if(document.readyState!=='complete'||!t.trim())return 'WAIT';if(!navigator.onLine||/APPLICATION LOADING|SERVICE WAKING UP|START BUILDING ON RENDER TODAY|ERR_INTERNET_DISCONNECTED|Web page not available|net::ERR_/i.test(t)){document.open();document.write('<!doctype html><html lang=\\"ar\\" dir=\\"rtl\\"><head><meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\"><title>ABSHER_RECOVERY</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101827;color:#fff;font-family:Arial,sans-serif;text-align:center;padding:24px}.brand{font-size:30px;font-weight:900;color:#fff}.dot{width:9px;height:9px;border-radius:50%;background:#e11d48;display:inline-block;margin:0 5px;animation:p 1s infinite alternate}@keyframes p{to{opacity:.2}}p{color:#d1d5db;font-size:16px}small{color:#9ca3af}</style></head><body><main><div class=\\"brand\\">أبشر بي</div><p>جارٍ الاتصال بخدمات أبشر بي<span class=\\"dot\\"></span></p><small>يرجى الانتظار، سنعيد المحاولة تلقائياً</small></main></body></html>');document.close();return 'OVERLAY';}return 'READY';})()",
                value -> {
                    if (value != null && value.contains("OVERLAY")) {
                        absherRecoveryHandler.postDelayed(() -> webView.reload(), 5000);
                        absherRecoveryHandler.postDelayed(this, 6000);
                    } else if (value != null && value.contains("WAIT")) {
                        absherRecoveryHandler.postDelayed(this, 2000);
                    } else {
                        absherRecoveryChecks = 0;
                        absherRecoveryHandler.removeCallbacks(this);
                    }
                }
            );
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AbsherPushPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override public void onResume() {
        super.onResume();
        absherRecoveryHandler.removeCallbacks(absherRecoveryCheck);
        absherRecoveryChecks = 0;
        absherRecoveryHandler.postDelayed(absherRecoveryCheck, 1000);
    }

    @Override public void onPause() {
        absherRecoveryHandler.removeCallbacks(absherRecoveryCheck);
        super.onPause();
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
`);
  }
  fs.writeFileSync(activityPath, source);
} else {
  let source = fs.readFileSync(activityPath, 'utf8');
  if (!source.includes('registerPlugin(AbsherPushPlugin::class.java)')) {
    source = source.replace(/import com\.getcapacitor\.BridgeActivity/,
      'import com.getcapacitor.BridgeActivity\nimport com.getcapacitor.Plugin\nimport android.os.Bundle');
    source = source.replace(/class MainActivity\s*:\s*BridgeActivity\(\)\s*\{?/, `class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AbsherPushPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
`);
  }
  fs.writeFileSync(activityPath, source);
}
console.log('UnifiedPush native integration injected for ' + appId);
