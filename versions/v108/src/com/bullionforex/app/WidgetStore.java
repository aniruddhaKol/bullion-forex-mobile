package com.bullionforex.app;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;

/** Last API response (v1), shared by the app and the widget. */
public final class WidgetStore {
    private static final String PREFS = "rates-v6", KEY = "latest";
    /** Rates under 24 hours old are not reloaded automatically (only by the user). */
    public static final long STALE_MS = 24L * 60 * 60 * 1000;

    public static boolean fresh(Context context) {
        long age = System.currentTimeMillis() - read(context).optLong("receivedAt", 0);
        return age >= 0 && age < STALE_MS;
    }

    public static JSONObject read(Context context) {
        try {
            JSONObject json = new JSONObject(context.getSharedPreferences(PREFS, 0).getString(KEY, "{}"));
            return json.optInt("v") == 1 && json.optJSONObject("rates") != null ? json : new JSONObject();
        } catch(Exception error) { return new JSONObject(); }
    }

    /** Saves a successful response and redraws all widgets. */
    public static void save(Context context, JSONObject response) {
        try {
            response.put("receivedAt", System.currentTimeMillis());
            context.getSharedPreferences(PREFS, 0).edit().putString(KEY, response.toString()).apply();
            BullionWidget.updateAll(context);
        } catch(Exception error) { android.util.Log.w("BullionWidget", "Could not save rates", error); }
    }

    private static JSONObject rate(JSONObject response, String key) {
        JSONObject rates = response.optJSONObject("rates");
        return rates == null ? null : rates.optJSONObject(key);
    }

    public static double value(JSONObject response, String key) {
        JSONObject rate = rate(response, key);
        double value = rate == null ? Double.NaN : rate.optDouble("value", Double.NaN);
        return Double.isFinite(value) && value > 0 ? value : Double.NaN;
    }

    public static boolean international(JSONObject response, String key) {
        JSONObject rate = rate(response, key);
        return rate != null && "INTL".equals(rate.optString("source"));
    }

    /** Error code reported for this rate (or for all rates), or null. */
    public static String error(JSONObject response, String key) {
        JSONArray errors = response.optJSONArray("errors");
        String group = key.equals("usd") || key.equals("eur") || key.equals("gbp") ? "forex" : key;
        for(int i = 0; errors != null && i < errors.length(); i++) {
            JSONObject e = errors.optJSONObject(i);
            if(e != null && (group.equals(e.optString("rate")) || "all".equals(e.optString("rate")))) return e.optString("code", null);
        }
        return null;
    }
}
