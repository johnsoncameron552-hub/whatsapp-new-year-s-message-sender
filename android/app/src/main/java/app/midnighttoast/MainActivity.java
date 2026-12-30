package app.midnighttoast;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.net.InetSocketAddress;
import java.net.Socket;

/** A window onto the page served by the engine in SenderService. */
public class MainActivity extends Activity {
    private static long lastPageCrash = Long.MIN_VALUE / 2;

    private final Bridge bridge = new Bridge();
    private FrameLayout frame;
    private WebView web;
    private TextView status;
    private volatile boolean gone;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bottle));
        web.setVisibility(View.INVISIBLE);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebChromeClient(new WebChromeClient()); // makes confirm() work
        web.setWebViewClient(new WebViewClient() {
            // Nothing but the app's own page may load here, because the page can call Bridge.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request.getUrl().toString().startsWith(Engine.ADDRESS)) return false;
                launch(new Intent(Intent.ACTION_VIEW, request.getUrl()));
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                web.setVisibility(View.VISIBLE);
                status.setVisibility(View.GONE);
            }

            /** Android drops pages when memory runs low. Messages are safe, they live in SenderService. */
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                frame.removeView(web);
                web.destroy();
                web = null;
                long now = SystemClock.elapsedRealtime();
                boolean again = now - lastPageCrash < 5 * 60_000;
                lastPageCrash = now;
                if (again) offerBrowser();
                else recreate();
                return true;
            }
        });
        web.addJavascriptInterface(bridge, "Phone");

        status = new TextView(this);
        status.setText("Getting ready…");
        status.setTextColor(getColor(R.color.foil));
        status.setTextSize(18);
        status.setGravity(android.view.Gravity.CENTER);
        frame = new FrameLayout(this);
        frame.addView(web);
        frame.addView(status);
        setContentView(frame);

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
        new Thread(this::loadWhenReady).start();
    }

    private void loadWhenReady() {
        for (int tries = 0; !gone; tries++) {
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress("127.0.0.1", Engine.PORT), 500);
                String url = Engine.ADDRESS + "?key=" + Engine.key(this);
                runOnUiThread(() -> { if (web != null) web.loadUrl(url); });
                return;
            } catch (Exception notYet) {
                if (tries == 100) runOnUiThread(() -> status.setText("Still starting. If this stays, close the app and open it again."));
                try { Thread.sleep(300); } catch (InterruptedException e) { return; }
            }
        }
    }

    /** For phones whose built-in page viewer is broken. The same page works in any browser on this phone. */
    private void offerBrowser() {
        status.setText("This phone keeps closing the page.\n\nTap here to open it in your browser instead.");
        status.setVisibility(View.VISIBLE);
        status.setOnClickListener(v -> {
            try {
                launch(new Intent(Intent.ACTION_VIEW, Uri.parse(Engine.ADDRESS + "?key=" + Engine.key(this))));
            } catch (java.io.IOException e) {
                status.setText("Could not open the page: " + e.getMessage());
            }
        });
        if (!bridge.canRunInBackground()) bridge.allowBackground();
    }

    @Override
    protected void onStart() {
        super.onStart();
        SenderService.start(this, SenderService.OPEN);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.onPhoneReturn && onPhoneReturn()", null);
    }

    @Override
    protected void onStop() {
        super.onStop();
        try {
            SenderService.start(this, SenderService.CLOSED);
        } catch (IllegalStateException tooLate) {
            // Already in the background. The service then just stays up longer than it needs to.
        }
    }

    @Override
    protected void onDestroy() {
        gone = true;
        if (web != null) web.destroy();
        web = null;
        super.onDestroy();
    }

    private void launch(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Nothing on this phone can open that.", Toast.LENGTH_LONG).show();
        }
    }

    /** What the page can ask the phone to do. */
    private final class Bridge {
        @JavascriptInterface
        public boolean canRunInBackground() {
            return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
        }

        @SuppressLint("BatteryLife")
        @JavascriptInterface
        public void allowBackground() {
            runOnUiThread(() -> launch(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("WhatsApp code", text)));
        }

        @JavascriptInterface
        public void openWhatsApp() {
            Intent intent = getPackageManager().getLaunchIntentForPackage("com.whatsapp");
            if (intent == null) intent = getPackageManager().getLaunchIntentForPackage("com.whatsapp.w4b");
            Intent found = intent;
            runOnUiThread(() -> {
                if (found == null) Toast.makeText(MainActivity.this, "WhatsApp is not installed on this phone.", Toast.LENGTH_LONG).show();
                else launch(found);
            });
        }
    }
}
