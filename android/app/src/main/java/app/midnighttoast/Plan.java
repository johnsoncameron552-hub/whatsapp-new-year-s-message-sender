package app.midnighttoast;

import android.content.Context;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONObject;

/** What the server has saved in messages.json, boiled down to what Android needs to know. */
final class Plan {
    static final String FILE = "messages.json";

    /** Messages this phone still has to do something for. */
    int pending;
    /** When the first of those is due, or Long.MAX_VALUE. */
    long next = Long.MAX_VALUE;
    int sent;
    int problems;

    static Plan read(Context context) {
        Plan plan = new Plan();
        File file = new File(Engine.dataDir(context), FILE);
        if (!file.exists()) return plan;
        try {
            JSONArray jobs = new JSONArray(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
            for (int i = 0; i < jobs.length(); i++) {
                JSONObject job = jobs.getJSONObject(i);
                switch (job.getString("status")) {
                    case "waiting":
                    case "sending":
                        plan.pending++;
                        plan.next = Math.min(plan.next, job.getLong("at"));
                        break;
                    case "queued": // on its way to WhatsApp right now
                    case "handing":
                        plan.pending++;
                        plan.next = 0;
                        break;
                    case "sent":
                    case "delivered":
                        plan.sent++;
                        break;
                    case "failed":
                    case "missed":
                    case "unsure":
                        plan.problems++;
                        break;
                    default: // "handed": WhatsApp has it
                }
            }
        } catch (Exception e) {
            // Better to stay awake for nothing than to sleep through midnight.
            plan.pending = 1;
            plan.next = 0;
        }
        return plan;
    }
}
