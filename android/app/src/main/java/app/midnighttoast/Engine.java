package app.midnighttoast;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.system.Os;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.SecureRandom;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** The Node server that does the real work, the same code as the desktop version. */
final class Engine {
    static final int PORT = 2027;
    static final String ADDRESS = "http://127.0.0.1:" + PORT + "/";

    private Engine() {}

    static native int run(String[] args);

    static File dataDir(Context context) {
        return new File(context.getFilesDir(), "data");
    }

    /** Shared only between the app's own page and its server, so other apps on the phone are locked out. */
    static synchronized String key(Context context) throws IOException {
        File file = new File(context.getFilesDir(), "key");
        if (!file.exists()) {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            StringBuilder hex = new StringBuilder();
            for (byte b : random) hex.append(String.format("%02x", b));
            File temp = new File(context.getFilesDir(), "key.tmp");
            Files.write(temp.toPath(), hex.toString().getBytes(StandardCharsets.US_ASCII));
            if (!temp.renameTo(file)) throw new IOException("Could not save the key");
        }
        return new String(Files.readAllBytes(file.toPath()), StandardCharsets.US_ASCII);
    }

    /** Blocks for as long as the server runs. */
    static int start(Context context) throws Exception {
        File code = unpack(context);
        File data = dataDir(context);
        data.mkdirs();
        Os.setenv("NYE_DEVICE", "phone", true);
        Os.setenv("NYE_KEY", key(context), true);
        Os.setenv("NYE_DATA", data.getPath(), true);
        Os.setenv("PORT", String.valueOf(PORT), true);
        Os.setenv("NO_OPEN", "1", true);
        Os.setenv("HOME", context.getFilesDir().getPath(), true);
        Os.setenv("TMPDIR", context.getCacheDir().getPath(), true);
        System.loadLibrary("node");
        System.loadLibrary("engine");
        return run(new String[] {"node", "--require", new File(code, "compat.cjs").getPath(), new File(code, "server.js").getPath()});
    }

    /** Unpacks the server code the first time, and again after every app update. */
    private static File unpack(Context context) throws Exception {
        PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        File target = new File(context.getFilesDir(), "engine-" + info.lastUpdateTime);
        if (target.isDirectory()) return target;
        File[] old = context.getFilesDir().listFiles((dir, name) -> name.startsWith("engine-"));
        if (old != null) for (File dir : old) delete(dir);

        File temp = new File(context.getFilesDir(), "engine-unpacking");
        String root = temp.getCanonicalPath() + File.separator;
        try (InputStream asset = context.getAssets().open("engine.zip"); ZipInputStream zip = new ZipInputStream(asset)) {
            byte[] buffer = new byte[65536];
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                File file = new File(temp, entry.getName());
                if (!file.getCanonicalPath().startsWith(root)) throw new IOException("Bad path in engine.zip");
                if (entry.isDirectory()) continue;
                file.getParentFile().mkdirs();
                try (OutputStream out = new FileOutputStream(file)) {
                    for (int n; (n = zip.read(buffer)) > 0; ) out.write(buffer, 0, n);
                }
            }
        }
        if (!temp.renameTo(target)) throw new IOException("Could not unpack the app");
        return target;
    }

    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        file.delete();
    }
}
