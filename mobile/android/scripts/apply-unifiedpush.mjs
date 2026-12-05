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
