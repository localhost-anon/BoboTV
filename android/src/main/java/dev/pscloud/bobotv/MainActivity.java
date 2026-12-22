package dev.pscloud.bobotv;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Button;
import android.widget.FrameLayout;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

public final class MainActivity extends Activity {
    private static final String HOME = "https://bobotv.pscloud.dev/index.html";
    private static final String SEED_SALT = "bobotv-and-seed-v1:";
    private FrameLayout root;
    private WebView web;
    private Button retry;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback callback;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(0xff10132a);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets padding = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                // Fullscreen video uses the whole screen, under the hidden bars.
                if (fullscreen != null) view.setPadding(0, 0, 0, 0);
                else view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return insets;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        web = new WebView(this);
        root.addView(web);
        retry = new Button(this);
        retry.setText("Couldn't open Bobo TV. Tap to retry");
        retry.setVisibility(View.GONE);
        root.addView(retry, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        retry.setOnClickListener(v -> load());

        WebSettings settings = web.getSettings();
        if (isTv()) {
            // The web app lays itself out 1920 px wide on Android TV (js/launch.js);
            // a wide viewport lets the WebView scale that page to the screen.
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            web.setFocusable(true);
            web.requestFocus();
        }
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // Reject new windows instead of opening popup targets in this WebView.
        settings.setSupportMultipleWindows(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                if (!"https".equals(url.getScheme())) return true;
                // The YouTube player needs a cross-origin iframe.
                return req.isForMainFrame() && !HOME.equals(withoutFragment(url.toString()));
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError e) {
                if (req.isForMainFrame()) failed();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse r) {
                if (req.isForMainFrame()) failed();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View view, CustomViewCallback cb) {
                if (fullscreen != null) { cb.onCustomViewHidden(); return; }
                fullscreen = view;
                callback = cb;
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                systemBars(false);
            }
            @Override public void onHideCustomView() { leaveFullscreen(); }
        });
        load();
    }

    private void load() {
        retry.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.loadUrl(HOME + seedFragment());
    }

    // ANDROID_ID stays the same for this app on this phone across reinstalls
    // (same signing key), so the phone keeps its device ID and its family.
    // Only a one-way hash leaves the app, after "#", which no server receives.
    // The web app saves it and removes it from the address bar.
    private String seedFragment() {
        try {
            String id = Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
            if (id == null || id.isEmpty()) return "";
            byte[] hash = MessageDigest.getInstance("SHA-256").digest((SEED_SALT + id).getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : hash) hex.append(String.format("%02x", b));
            return "#s=" + hex + "&k=" + (isTv() ? "atv" : "and");
        } catch (Exception e) {
            return ""; // the web app then makes a random seed
        }
    }

    // Android TV (Leanback) devices report the television UI mode.
    private boolean isTv() {
        UiModeManager ui = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        return ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    private static String withoutFragment(String url) {
        if (url == null) return "";
        int i = url.indexOf('#');
        return i < 0 ? url : url.substring(0, i);
    }

    private void failed() {
        web.setVisibility(View.GONE);
        retry.setVisibility(View.VISIBLE);
    }

    private void leaveFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        systemBars(true);
        WebChromeClient.CustomViewCallback cb = callback;
        callback = null;
        cb.onCustomViewHidden();
    }

    // Hide the status and navigation bars in fullscreen video; a swipe from the
    // edge shows them for a moment. The picture follows the phone's rotation.
    @SuppressWarnings("deprecation")
    private void systemBars(boolean show) {
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                if (show) c.show(WindowInsets.Type.systemBars());
                else {
                    c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    c.hide(WindowInsets.Type.systemBars());
                }
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(show ? 0
                    : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        root.requestApplyInsets();
    }

    @Override public void onBackPressed() { back(); }

    private void back() {
        if (fullscreen != null) { leaveFullscreen(); return; }
        if (!HOME.equals(withoutFragment(web.getUrl())) || retry.getVisibility() == View.VISIBLE) { finish(); return; }
        // Reuse the web app's Escape handler and synchronous double-Back exit.
        web.evaluateJavascript("(function(){var close=window.close,exit=false;try{" +
                "window.close=function(){exit=true;};" +
                "var handled=!document.dispatchEvent(new KeyboardEvent('keydown'," +
                "{key:'Escape',bubbles:true,cancelable:true}));return exit||!handled;" +
                "}finally{window.close=close;}})()", result -> {
            if (!"false".equals(result)) finish();
        });
    }

    @Override protected void onPause() {
        web.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        web.onResume();
    }
    @Override protected void onDestroy() {
        leaveFullscreen();
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
