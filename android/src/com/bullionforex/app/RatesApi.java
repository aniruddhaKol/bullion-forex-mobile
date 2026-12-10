package com.bullionforex.app;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Single rates endpoint (Supabase edge function) shared by the app and the widget. */
public final class RatesApi {
    public static final String URL_LATEST = "https://mbyyesfvbpdttztiopfd.supabase.co/functions/v1/bullion-forex";
    /** App-side codes: E901 function unreachable/timeout, E902 invalid response. */
    public static final class Failure extends Exception { public final String code; Failure(String code) { super(code); this.code = code; } }

    /** Latest rates. */
    public static JSONObject fetch() throws Failure {
        JSONObject json = get(URL_LATEST);
        if(json.optJSONObject("rates") == null) throw new Failure(firstError(json));
        return json;
    }

    /** One trend view: {@code item} (gold, silver, platinum, usd, eur, gbp) over {@code range} (daily, weekly, monthly, yearly). */
    public static JSONObject trendView(String item, String range) throws Failure {
        if(!item.matches("[a-z]{3,8}") || !range.matches("daily|weekly|monthly|yearly")) throw new Failure("E902");
        JSONObject json = get(URL_LATEST + "?item=" + item + "&range=" + range);
        if(json.optJSONArray("points") == null) throw new Failure(firstError(json));
        return json;
    }

    private static String firstError(JSONObject json) {
        JSONArray errors = json.optJSONArray("errors");
        return errors != null && errors.length() > 0 ? errors.optJSONObject(0).optString("code", "E902") : "E902";
    }

    private static JSONObject get(String url) throws Failure {
        HttpsURLConnection connection = null;
        String body;
        try {
            connection = (HttpsURLConnection)new URL(url).openConnection();
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(30000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "BullionForexAndroid/1.0.9");
            int status = connection.getResponseCode();
            try(InputStream input = status < 400 ? connection.getInputStream() : connection.getErrorStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if(input == null) throw new Failure("E902");
                byte[] buffer = new byte[4096]; int count;
                while((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                    if(output.size() > 1048576) throw new Failure("E902");
                }
                body = output.toString("UTF-8");
            }
        } catch(Failure failure) { throw failure; }
        catch(Exception error) { throw new Failure("E901"); }
        finally { if(connection != null) connection.disconnect(); }
        try {
            JSONObject json = new JSONObject(body);
            if(json.optInt("v") != 1) throw new Failure("E902");
            return json;
        } catch(Failure failure) { throw failure; }
        catch(Exception error) { throw new Failure("E902"); }
    }
}
