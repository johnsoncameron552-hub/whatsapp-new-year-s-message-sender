package app.midnighttoast;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.util.Log;

/** Brings the sender back to life shortly before it is needed, and after a restart or update. */
public class WakeReceiver extends BroadcastReceiver {
    /** Time to get out of deep sleep, reconnect to WhatsApp and settle. */
    static final long HEAD_START = 5 * 60_000;
    private static final int EARLY = 1;
    private static final int ON_TIME = 2;

    @Override
    public void onReceive(Context context, Intent intent) {
        Plan plan = Plan.read(context);
        if (plan.pending == 0) return;
        // A phone restart wipes all alarms. Set them first, so they work even if the service may not start now.
        set(context, plan.next);
        // Keep the phone awake until the service has started and can do that itself.
        context.getSystemService(PowerManager.class)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MidnightToast:handover")
            .acquire(60_000);
        try {
            SenderService.start(context, SenderService.WAKE);
        } catch (IllegalStateException notNow) {
            Log.w("MidnightToast", "Android will not start the sender yet. The alarm will.", notNow);
        }
    }

    /** Two alarms: one early, as an alarm clock, which Android never delays. One right on time as a backup. */
    static void set(Context context, long next) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent early = intent(context, EARLY);
        PendingIntent onTime = intent(context, ON_TIME);
        alarms.cancel(early);
        alarms.cancel(onTime);
        long now = System.currentTimeMillis();
        if (next == Long.MAX_VALUE || next <= now) return;
        try {
            if (next - HEAD_START > now) {
                PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
                alarms.setAlarmClock(new AlarmManager.AlarmClockInfo(next - HEAD_START, open), early);
            }
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, onTime);
        } catch (SecurityException exactAlarmsTurnedOff) { // possible on Android 12
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next - HEAD_START, early);
        }
    }

    private static PendingIntent intent(Context context, int which) {
        return PendingIntent.getBroadcast(context, which, new Intent(context, WakeReceiver.class).setAction("wake" + which),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
