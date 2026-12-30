package app.midnighttoast;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.FileObserver;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.text.format.DateUtils;
import android.util.Log;

/**
 * Runs the server. Stays up while the app is open or this phone still has messages to send. In between it lets
 * the phone sleep, and WakeReceiver's alarms bring everything back a few minutes before the time.
 */
public class SenderService extends Service {
    static final String OPEN = "open";
    static final String CLOSED = "closed";
    static final String WAKE = "wake";
    private static final String TAG = "MidnightToast";
    private static final int RUNNING = 1;
    private static final int RESULT = 2;
    /** Long enough to switch to WhatsApp and link, or for the last delivery receipts to arrive. */
    private static final long LINGER = 10 * 60_000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable refresh = this::refresh;
    private final Runnable stopIfIdle = this::stopIfIdle;
    private FileObserver watcher;
    private PowerManager.WakeLock awake;
    private boolean started;
    private boolean open;
    private boolean hadPending;

    static void start(Context context, String action) {
        context.startForegroundService(new Intent(context, SenderService.class).setAction(action));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel("running", "Waiting to send", NotificationManager.IMPORTANCE_LOW));
        notifications.createNotificationChannel(new NotificationChannel("result", "How it went", NotificationManager.IMPORTANCE_DEFAULT));
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MidnightToast:sending");
        awake.setReferenceCounted(false);

        Engine.dataDir(this).mkdirs();
        // The server saves by writing a new file and renaming it into place.
        watcher = new FileObserver(Engine.dataDir(this).getPath(), FileObserver.MOVED_TO) {
            @Override
            public void onEvent(int event, String name) {
                if (Plan.FILE.equals(name)) main.post(refresh);
            }
        };
        watcher.startWatching();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? WAKE : intent.getAction();
        if (OPEN.equals(action)) open = true;
        if (CLOSED.equals(action)) open = false;
        refresh();
        if (!started) {
            started = true;
            // Node wants more stack than Android gives a thread by default.
            new Thread(null, this::runEngine, "engine", 16L << 20).start();
        }
        return START_STICKY;
    }

    private void runEngine() {
        try {
            int code = Engine.start(this);
            Log.e(TAG, "The engine stopped with code " + code);
        } catch (Throwable e) {
            Log.e(TAG, "The engine could not start", e);
        }
        // Node cannot run twice in one process. End this one; START_STICKY and the alarms bring back a fresh one.
        Process.killProcess(Process.myPid());
    }

    private void refresh() {
        main.removeCallbacks(refresh);
        main.removeCallbacks(stopIfIdle);
        Plan plan = Plan.read(this);
        long wait = plan.next - System.currentTimeMillis();

        Notification notification = notification("running", describe(plan)).setOngoing(true).build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(RUNNING, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(RUNNING, notification);
        } catch (IllegalStateException e) {
            // Android restarted us in the background without permission to stay. The alarms still work.
            Log.w(TAG, "Running without a foreground notification", e);
        }

        WakeReceiver.set(this, plan.next);
        if (plan.pending > 0 && wait <= WakeReceiver.HEAD_START + 30_000) {
            awake.acquire(60 * 60_000); // the limit is only a safety net
        } else if (awake.isHeld()) {
            awake.release();
        }
        if (plan.pending > 0) {
            // Look again when the head start begins, in case the phone is already awake then.
            main.postDelayed(refresh, wait > WakeReceiver.HEAD_START ? wait - WakeReceiver.HEAD_START + 1000 : 60_000);
        } else if (!open) {
            main.postDelayed(stopIfIdle, LINGER);
        }
        if (hadPending && !open && plan.pending == 0 && plan.sent + plan.problems > 0) announce(plan);
        hadPending = plan.pending > 0;
    }

    private void stopIfIdle() {
        if (open || Plan.read(this).pending > 0) return;
        stopSelf();
    }

    private String describe(Plan plan) {
        if (plan.pending == 0) return "Ready when you are";
        String people = plan.pending == 1 ? "1 message" : plan.pending + " messages";
        if (plan.next <= System.currentTimeMillis()) return "Sending " + people;
        String when = DateUtils.formatDateTime(this, plan.next, DateUtils.FORMAT_SHOW_TIME | DateUtils.FORMAT_SHOW_DATE | DateUtils.FORMAT_ABBREV_ALL);
        return people + " going out " + when;
    }

    private void announce(Plan plan) {
        String text = plan.sent + " sent" + (plan.problems > 0 ? ", " + plan.problems + " to look at" : "");
        getSystemService(NotificationManager.class).notify(RESULT, notification("result", text).setAutoCancel(true).build());
    }

    private Notification.Builder notification(String channel, String text) {
        PendingIntent tap = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, channel).setSmallIcon(R.drawable.ic_status).setColor(getColor(R.color.bottle)).setContentTitle("Midnight Toast")
            .setContentText(text).setContentIntent(tap);
    }

    /** Swiped away from recent apps. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        open = false;
        refresh();
        stopIfIdle();
    }

    @Override
    public void onDestroy() {
        watcher.stopWatching();
        if (awake.isHeld()) awake.release();
        super.onDestroy();
        Process.killProcess(Process.myPid()); // takes Node down with it
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
