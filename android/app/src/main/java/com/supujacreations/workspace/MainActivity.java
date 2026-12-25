package com.supujacreations.workspace;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private static final String NOTIFICATION_HOST = "app.supujacreations.com";
    private static final String NOTIFICATION_ORIGIN = "https://" + NOTIFICATION_HOST;
    private String pendingNotificationRoute;
    private boolean notificationDispatchInProgress;
    private boolean notificationDispatchRequested;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FieldTrackerPlugin.class);
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView webView) {
                dispatchPendingRouteToWebView();
            }
        });
        super.onCreate(savedInstanceState);
        SpcFirebaseMessagingService.ensureAlertChannel(this);
        SpcFirebaseMessagingService.setTokenListener(this::dispatchFcmTokenToWebView);
        handleNotificationIntent(getIntent(), false);
        // Hardware & feature permissions are requested on-demand by the web CRM's
        // ModulePermissionPromptModal via FieldTrackerPlugin so users are only prompted
        // when opening a module that actually needs a permission.
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent, true);
    }

    private String extractSafeRoute(Intent intent) {
        if (intent == null) return null;
        String raw = intent.getStringExtra("spc_route");
        if (raw == null || raw.trim().isEmpty()) {
            raw = intent.getStringExtra("url");
        }
        if (raw == null || raw.trim().isEmpty()) {
            raw = intent.getStringExtra("route");
        }
        if (raw == null) return null;
        String clean = raw.trim();
        if (clean.isEmpty() || clean.indexOf('\\') >= 0 || clean.indexOf('\t') >= 0
                || clean.indexOf('\n') >= 0 || clean.indexOf('\r') >= 0) {
            return null;
        }
        if (!clean.startsWith("/")) {
            Uri uri = Uri.parse(clean);
            if (!isNotificationOrigin(uri)) return null;
            String path = uri.getEncodedPath();
            String query = uri.getEncodedQuery();
            String fragment = uri.getEncodedFragment();
            clean = (path == null || path.isEmpty() ? "/home" : path)
                + (query == null ? "" : "?" + query)
                + (fragment == null ? "" : "#" + fragment);
        }
        return clean.startsWith("/") && !clean.startsWith("//") ? clean : null;
    }

    private boolean isNotificationOrigin(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme())
            && NOTIFICATION_HOST.equalsIgnoreCase(uri.getHost())
            && uri.getUserInfo() == null
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private void handleNotificationIntent(Intent intent, boolean shouldDispatch) {
        String extracted = extractSafeRoute(intent);
        if (intent != null) {
            intent.removeExtra("spc_route");
            intent.removeExtra("url");
            intent.removeExtra("route");
        }
        if (extracted != null && !extracted.isEmpty()) {
            pendingNotificationRoute = extracted;
            if (shouldDispatch) {
                dispatchPendingRouteToWebView();
            }
        }
    }

    private void dispatchPendingRouteToWebView() {
        if (pendingNotificationRoute == null || getBridge() == null || getBridge().getWebView() == null) return;
        if (notificationDispatchInProgress) {
            notificationDispatchRequested = true;
            return;
        }

        WebView webView = getBridge().getWebView();
        String currentUrl = webView.getUrl();
        if (currentUrl == null || currentUrl.trim().isEmpty() || "about:blank".equalsIgnoreCase(currentUrl.trim())) return;
        String route = pendingNotificationRoute;
        if (!isNotificationOrigin(Uri.parse(currentUrl))) {
            if (webView.getProgress() == 100) loadNotificationRoute(webView, route);
            return;
        }

        String quotedRoute = JSONObject.quote(route);
        String js = "(() => {"
            + " if (window.location.origin !== '" + NOTIFICATION_ORIGIN + "' || document.readyState === 'loading') return 'waiting';"
            + " try { window.localStorage.setItem('spc_pending_notification_route', " + quotedRoute + ");"
            + " window.dispatchEvent(new CustomEvent('spc_native_route', { detail: { url: " + quotedRoute + " } }));"
            + " return 'stored'; } catch(e) { return 'unavailable'; }"
            + " })()";
        notificationDispatchInProgress = true;
        try {
            webView.evaluateJavascript(js, result -> {
                notificationDispatchInProgress = false;
                boolean retry = notificationDispatchRequested;
                notificationDispatchRequested = false;
                if (route.equals(pendingNotificationRoute)) {
                    if ("\"stored\"".equals(result)) {
                        pendingNotificationRoute = null;
                    } else if ("\"unavailable\"".equals(result) || webView.getProgress() == 100) {
                        loadNotificationRoute(webView, route);
                    }
                }
                if (retry) dispatchPendingRouteToWebView();
            });
        } catch (Exception ignored) {
            notificationDispatchInProgress = false;
        }
    }

    private void loadNotificationRoute(WebView webView, String route) {
        try {
            webView.loadUrl(NOTIFICATION_ORIGIN + route);
            if (route.equals(pendingNotificationRoute)) {
                pendingNotificationRoute = null;
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        // Prevent frozen white screen if Android OS killed the WebView render process in background
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                String url = webView.getUrl();
                if (url == null || url.trim().isEmpty() || "about:blank".equalsIgnoreCase(url.trim())) {
                    if (pendingNotificationRoute != null) {
                        loadNotificationRoute(webView, pendingNotificationRoute);
                    } else {
                        webView.loadUrl(NOTIFICATION_ORIGIN);
                    }
                }
                // Ensure in-app file downloads open in external system browser/download manager
                webView.setDownloadListener((downloadUrl, userAgent, contentDisposition, mimetype, contentLength) -> {
                    try {
                        android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_VIEW);
                        i.setData(android.net.Uri.parse(downloadUrl));
                        startActivity(i);
                    } catch (Exception ignored) {}
                });
                // Inject native versionCode & dynamic capability flag for web CRM bridge
                long vCode = 1302L;
                try {
                    android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                    vCode = androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(pInfo);
                } catch (Exception ignored) {}
                webView.evaluateJavascript(
                    "try { window.localStorage.setItem('spc_android_version_code', '" + vCode + "'); window.localStorage.setItem('spc_android_dynamic_perms', '1'); } catch(e){}",
                    null
                );
                dispatchPendingRouteToWebView();
            }
        } catch (Exception ignored) {}
    }

    private void dispatchFcmTokenToWebView(String token) {
        if (token == null || token.trim().isEmpty()) return;
        runOnUiThread(() -> {
            try {
                if (getBridge() == null || getBridge().getWebView() == null) return;
                String quoted = JSONObject.quote(token.trim());
                String js = "try { window.dispatchEvent(new CustomEvent('spc_fcm_token_updated', { detail: { token: " + quoted + " } })); } catch(e){}";
                getBridge().getWebView().evaluateJavascript(js, null);
            } catch (Exception ignored) {}
        });
    }
}
