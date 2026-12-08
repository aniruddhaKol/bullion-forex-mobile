package com.bullionforex.app;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.graphics.Color;
import android.webkit.JavascriptInterface;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private WebView web;
    private final ExecutorService requests = Executors.newSingleThreadExecutor();
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                return !request.getUrl().toString().startsWith("file:///android_asset/");
            }
        });
        web.addJavascriptInterface(new RateBridge(), "AndroidRates");
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if(android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(android.view.WindowInsets.Type.systemBars());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        setContentView(root);
        web.loadUrl("file:///android_asset/index.html");
    }
    // Android 13+ (and always when targeting 36) delivers Back through OnBackInvokedCallback, not onBackPressed.
    private Object backCallback;
    private void setBackToPage(boolean open) {
        if(android.os.Build.VERSION.SDK_INT < 33 || isFinishing() || isDestroyed()) return;
        android.window.OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        if(open && backCallback == null) {
            android.window.OnBackInvokedCallback callback = () -> web.evaluateJavascript("history.back()", null);
            backCallback = callback;
            dispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
        } else if(!open && backCallback != null) {
            dispatcher.unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback)backCallback);
            backCallback = null;
        }
    }
    private class RateBridge {
        /** Last saved API response, or "{}". */
        @JavascriptInterface public String savedRates() { return WidgetStore.read(getApplicationContext()).toString(); }
        /** Saved trend rows ({loadedAt, trend}) so Trends opens without downloading every time. */
        @JavascriptInterface public String savedTrend() { return getSharedPreferences("trend-v1", 0).getString("trend", "null"); }
        @JavascriptInterface public void saveTrend(String data) { if(data != null && data.length() < 1048576) getSharedPreferences("trend-v1", 0).edit().putString("trend", data).apply(); }
        /** While an in-page view (trends) is open, Back closes it instead of the app. */
        @JavascriptInterface public void innerView(final boolean open) { runOnUiThread(() -> setBackToPage(open)); }
        /** Light haptic tick for a tap (follows the system's touch-feedback setting; no permission needed). */
        @JavascriptInterface public void tick() { runOnUiThread(() -> web.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY)); }
        @JavascriptInterface public void toast(String message) {
            if(message == null || message.length() > 120) return;
            runOnUiThread(() -> {
                if(!isFinishing() && !isDestroyed()) android.widget.Toast.makeText(getApplicationContext(), message, android.widget.Toast.LENGTH_SHORT).show();
            });
        }
        /** Fetches the rates API, saves the response for the widget and replies with {body} or {error: code}. */
        @JavascriptInterface public void fetch(final int id) {
            requests.submit(() -> {
                String result;
                try {
                    JSONObject response = RatesApi.fetch();
                    WidgetStore.save(getApplicationContext(), response);
                    result = new JSONObject().put("body", WidgetStore.read(getApplicationContext())).toString();
                } catch(RatesApi.Failure failure) {
                    result = "{\"error\":\"" + failure.code + "\"}";
                } catch(Exception error) {
                    result = "{\"error\":\"E902\"}";
                }
                reply(id, result);
            });
        }
        /** Fetches daily trend rows and replies with {body} or {error: code}. */
        @JavascriptInterface public void trend(final int id, final int days) {
            requests.submit(() -> {
                String result;
                try { result = new JSONObject().put("body", RatesApi.trend(days)).toString(); }
                catch(RatesApi.Failure failure) { result = "{\"error\":\"" + failure.code + "\"}"; }
                catch(Exception error) { result = "{\"error\":\"E902\"}"; }
                reply(id, result);
            });
        }
        private void reply(int id, String result) {
            final String script = "window.rateResponse(" + id + "," + result + ")";
            runOnUiThread(() -> { if(!isFinishing() && !isDestroyed()) web.evaluateJavascript(script, null); });
        }
    }
    @Override protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent); setIntent(intent);
        refreshIfStale();
    }
    /** Back from the widget, the app icon or another app: reload only if the last load is old (the page decides). */
    @Override protected void onResume() { super.onResume(); refreshIfStale(); }
    private void refreshIfStale() { if(web != null) web.evaluateJavascript("window.refreshIfStale&&refreshIfStale()", null); }
    @Override protected void onDestroy() {
        requests.shutdownNow();
        web.removeJavascriptInterface("AndroidRates");
        web.destroy();
        super.onDestroy();
    }
    @Override public void onBackPressed() {
        if(web.canGoBack()) web.goBack(); else super.onBackPressed();
    }
}
