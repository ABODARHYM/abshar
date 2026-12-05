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
const roleMark = {
  customer: 'M420 52 C376 52 340 88 340 132 C340 190 420 258 420 258 C420 258 500 190 500 132 C500 88 464 52 420 52 Z M420 104 A28 28 0 1 0 420 160 A28 28 0 1 0 420 104',
  store: 'M350 76 L490 76 L474 130 L366 130 Z M366 142 L474 142 L474 236 L366 236 Z M394 164 L446 164 L446 236 L394 236 Z',
  driver: 'M354 132 C354 72 402 42 448 60 C482 74 500 104 500 140 L470 140 C470 104 450 88 422 88 C394 88 382 108 382 132 Z M374 148 L498 148 L498 174 L374 174 Z',
  admin: 'M420 52 L500 82 L488 172 C478 218 448 248 420 266 C392 248 362 218 352 172 L340 82 Z M390 146 L412 168 L454 118 L472 134 L412 204 L372 164 Z',
  default: 'M420 52 L500 82 L488 172 C478 218 448 248 420 266 C392 248 362 218 352 172 L340 82 Z'
}[role];
const smallIcon = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp"
    android:viewportWidth="512" android:viewportHeight="512">
    <path android:fillColor="#FFFFFFFF"
        android:pathData="M96,376 A56,56 0,1 0 208,376 A56,56 0,1 0 96,376 M304,376 A56,56 0,1 0 416,376 A56,56 0,1 0 304,376 M152,376 L226,258 L314,258 L360,376 L332,376 L296,292 L242,292 L190,376 Z M218,258 L184,202 L214,202 L248,246 L300,246 L322,218 L350,218 L314,278 L226,278 Z M244,188 C244,146 276,116 318,116 C350,116 374,136 386,166 L356,176 C348,158 336,148 318,148 C294,148 276,164 276,188 Z M206,230 L246,230 L266,258 L230,258 Z" />
    <path android:fillColor="#FFFFFFFF" android:pathData="${roleMark}" />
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
      `import com.getcapacitor.BridgeActivity;\nimport ${appId}.AbsherPushPlugin;\nimport android.os.Bundle;\nimport android.content.Intent;`);
    source = source.replace(/extends BridgeActivity\s*\{/, `extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(${'AbsherPushPlugin'}.class);
        super.onCreate(savedInstanceState);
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
