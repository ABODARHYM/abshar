package com.absherbi.nativepush;

import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;

/**
 * Minimal bind target required by UnifiedPush distributors when they need to
 * temporarily raise the receiving application to foreground importance.
 * No application data or privileged operations are exposed through this binder.
 */
public class AbsherRaiseService extends Service {
    @Override
    public IBinder onBind(Intent intent) {
        return new Binder();
    }
}
