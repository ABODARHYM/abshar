package com.absherbi.nativepush;

import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;

/**
 * Minimal binding endpoint required by the UnifiedPush distributor.
 * It intentionally exposes no application data or privileged operations.
 */
public final class AbsherRaiseService extends Service {
    private final IBinder binder = new Binder();

    @Override
    public IBinder onBind(Intent intent) {
        return binder;
    }
}
