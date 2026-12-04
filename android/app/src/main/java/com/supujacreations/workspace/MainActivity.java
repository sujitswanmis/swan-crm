package com.supujacreations.workspace;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private String pendingNotificationRoute = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FieldTrackerPlugin.class);
        super.onCreate(savedInstanceState);
        SpcFirebaseMessagingService.ensureAlertChannel(this);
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
        if (clean.isEmpty()) return null;

        if (clean.startsWith("https://app.supujacreations.com")) {
            try {
                Uri uri = Uri.parse(clean);
                String path = uri.getEncodedPath();
                String query = uri.getEncodedQuery();
                if (path == null || path.isEmpty()) path = "/home";
                return (query != null && !query.isEmpty()) ? (path + "?" + query) : path;
            } catch (Exception ignored) {
                return "/home";
            }
        }
        if (clean.startsWith("/") && !clean.startsWith("//")) {
            return clean;
        }
        return null;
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
        if (pendingNotificationRoute == null || pendingNotificationRoute.isEmpty()) return;
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                android.webkit.WebView webView = getBridge().getWebView();
                String routeToOpen = pendingNotificationRoute;
                pendingNotificationRoute = null;
                String currentUrl = webView.getUrl();
                if (currentUrl == null || currentUrl.trim().isEmpty() || "about:blank".equalsIgnoreCase(currentUrl.trim())) {
                    webView.loadUrl("https://app.supujacreations.com" + routeToOpen);
                    return;
                }
                String quotedRoute = JSONObject.quote(routeToOpen);
                String js = "try { window.localStorage.setItem('spc_pending_notification_route', " + quotedRoute + "); window.dispatchEvent(new CustomEvent('spc_native_route', { detail: { url: " + quotedRoute + " } })); } catch(e){}";
                webView.post(() -> webView.evaluateJavascript(js, null));
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        // Prevent frozen white screen if Android OS killed the WebView render process in background
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                android.webkit.WebView webView = getBridge().getWebView();
                String url = webView.getUrl();
                if (url == null || url.trim().isEmpty() || "about:blank".equalsIgnoreCase(url.trim())) {
                    String target = (pendingNotificationRoute != null && !pendingNotificationRoute.isEmpty())
                        ? ("https://app.supujacreations.com" + pendingNotificationRoute)
                        : "https://app.supujacreations.com";
                    pendingNotificationRoute = null;
                    webView.loadUrl(target);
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
                long vCode = 1301L;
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
}
