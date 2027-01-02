package org.vyro.browser;

import android.annotation.SuppressLint;
import android.Manifest;
import android.app.DownloadManager;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.net.Uri;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.URLUtil;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import androidx.core.content.FileProvider;

/**
 * Native Android WebView host for web tabs (replaces sandboxed iframe on Android).
 * - Never exposes the Capacitor bridge to remote pages (no addJavascriptInterface).
 * - Injects the existing unchanged YouTube shield script via WebViewCompat.addDocumentStartJavaScript,
 *   scoped strictly to YouTube origins.
 * - Filters ad/tracker requests in shouldInterceptRequest using the exact VYRO rule set,
 *   never blocking googlevideo.com or core YouTube playback/auth endpoints.
 */
@CapacitorPlugin(name = "VyroWebView")
public class VyroWebViewPlugin extends Plugin {
    private static final String MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Mobile Safari/537.36";
    private static final String DESKTOP_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
    private static final int WEB_PERMISSION_REQUEST_CODE = 7056;

    private static final Set<String> YOUTUBE_ORIGINS =
        Collections.unmodifiableSet(new HashSet<>(Arrays.asList("https://youtube.com", "https://*.youtube.com")));

    private static final List<String> AD_DOMAINS = Arrays.asList(
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
        "adnxs.com", "advertising.com", "amazon-adsystem.com", "taboola.com", "outbrain.com",
        "pubmatic.com", "rubiconproject.com", "openx.net", "criteo.com", "criteo.net",
        "moatads.com", "adsafeprotected.com", "mediavine.com", "adthrive.com"
    );

    private static final List<String> TRACKER_DOMAINS = Arrays.asList(
        "google-analytics.com", "googletagmanager.com", "scorecardresearch.com", "hotjar.com",
        "mixpanel.com", "segment.io", "segment.com", "amplitude.com", "fullstory.com",
        "quantserve.com", "omtrdc.net", "clarity.ms", "sentry-cdn.com", "connect.facebook.net",
        "px.ads.linkedin.com", "analytics.tiktok.com"
    );

    private static final List<String> YT_AD_PATHS = Arrays.asList(
        "/pagead/", "/api/stats/ads", "/get_midroll_info", "/youtubei/v1/player/ad_break",
        "youtube.com/api/stats/qoe?adformat=", "s.youtube.com/api/stats/qoe?adformat=", "youtube.com/pagead/"
    );

    private static VyroWebViewPlugin activeInstance;

    private final Map<String, WebView> tabWebViews = new HashMap<>();
    private final Set<String> privateTabIds = new HashSet<>();
    private final Set<String> injectedIds = new HashSet<>();
    private final Map<Long, Runnable> downloadPollers = new HashMap<>();
    private final Map<String, Map<String, String>> sitePermissionDecisions = new HashMap<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private FrameLayout hostContainer;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;

    private String activeTabId;
    private String shieldScript = "";
    private String streamScript = "";
    private final Set<String> streamIds = new HashSet<>();
    private boolean overlaysOpen = false;
    private int topInsetPx = 0;
    private int bottomInsetPx = 0;
    private int cssTop = 0;
    private int cssBottom = 0;
    private int cssViewport = 0;
    private volatile boolean shieldsEnabled = true;
    private PendingAndroidPermission pendingAndroidPermission;

    private static final class PendingAndroidPermission {
        final String[] permissions;
        final Runnable onGranted;
        final Runnable onDenied;

        PendingAndroidPermission(String[] permissions, Runnable onGranted, Runnable onDenied) {
            this.permissions = permissions;
            this.onGranted = onGranted;
            this.onDenied = onDenied;
        }
    }

    @Override
    public void load() {
        activeInstance = this;
    }

    @Override
    protected void handleOnPause() {
        if (activeTabId != null) {
            WebView wv = tabWebViews.get(activeTabId);
            if (wv != null) {
                wv.onPause();
            }
        }
    }

    @Override
    protected void handleOnResume() {
        if (activeTabId != null) {
            WebView wv = tabWebViews.get(activeTabId);
            if (wv != null) {
                wv.onResume();
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        activeInstance = null;
        for (Runnable poller : downloadPollers.values()) {
            mainHandler.removeCallbacks(poller);
        }
        downloadPollers.clear();
        getActivity().runOnUiThread(() -> {
            exitFullscreenInternal();
            for (Map.Entry<String, WebView> entry : tabWebViews.entrySet()) {
                destroyWebView(entry.getValue(), privateTabIds.contains(entry.getKey()));
            }
            tabWebViews.clear();
            privateTabIds.clear();
            injectedIds.clear();
            streamIds.clear();
            if (hostContainer != null && hostContainer.getParent() instanceof ViewGroup) {
                ((ViewGroup) hostContainer.getParent()).removeView(hostContainer);
            }
            hostContainer = null;
        });
    }

    public static boolean handleBackPress() {
        VyroWebViewPlugin inst = activeInstance;
        if (inst == null) return false;
        if (inst.fullscreenView != null) {
            inst.getActivity().runOnUiThread(inst::exitFullscreenInternal);
            return true;
        }
        if (inst.activeTabId != null && !inst.overlaysOpen) {
            WebView wv = inst.tabWebViews.get(inst.activeTabId);
            if (wv != null && wv.getVisibility() == View.VISIBLE && wv.canGoBack()) {
                inst.getActivity().runOnUiThread(wv::goBack);
                return true;
            }
        }
        return false;
    }

    private void ensureHostContainer() {
        if (hostContainer != null) return;
        ViewGroup content = getActivity().findViewById(android.R.id.content);
        if (content == null) return;
        hostContainer = new FrameLayout(getContext());
        hostContainer.setBackgroundColor(Color.BLACK);
        hostContainer.setVisibility(View.GONE);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        );
        lp.topMargin = topInsetPx;
        lp.bottomMargin = bottomInsetPx;
        content.addView(hostContainer, lp);
    }

    private int dpToPx(int dp) {
        return Math.round(dp * getContext().getResources().getDisplayMetrics().density);
    }

    // Map web-page coordinates onto the real screen using the app WebView's actual size and position
    private void measureInsets() {
        View web = getBridge().getWebView();
        ViewGroup content = getActivity().findViewById(android.R.id.content);
        if (cssViewport <= 0 || web == null || content == null || web.getHeight() == 0) return;
        int[] webAt = new int[2];
        int[] contentAt = new int[2];
        web.getLocationInWindow(webAt);
        content.getLocationInWindow(contentAt);
        int offset = webAt[1] - contentAt[1];
        float scale = web.getHeight() / (float) cssViewport;
        topInsetPx = offset + Math.round(cssTop * scale);
        bottomInsetPx = content.getHeight() - offset - Math.round((cssViewport - cssBottom) * scale);
    }

    private void applyLayout() {
        if (hostContainer == null) return;
        measureInsets();
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) hostContainer.getLayoutParams();
        if (lp != null) {
            lp.topMargin = Math.max(0, topInsetPx);
            lp.bottomMargin = Math.max(0, bottomInsetPx);
            hostContainer.setLayoutParams(lp);
        }
        boolean showActive = !overlaysOpen && activeTabId != null && tabWebViews.containsKey(activeTabId);
        hostContainer.setVisibility(showActive ? View.VISIBLE : View.GONE);
        for (Map.Entry<String, WebView> entry : tabWebViews.entrySet()) {
            boolean isCurrent = showActive && entry.getKey().equals(activeTabId);
            entry.getValue().setVisibility(isCurrent ? View.VISIBLE : View.GONE);
            if (isCurrent) entry.getValue().onResume();
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView getOrCreateWebView(String tabId, boolean isPrivate, boolean isDesktopMode) {
        ensureHostContainer();
        WebView existing = tabWebViews.get(tabId);
        if (existing != null) return existing;

        WebView wv = new WebView(getContext());
        wv.setBackgroundColor(Color.BLACK);
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(!isPrivate);
        s.setDatabaseEnabled(!isPrivate);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(isPrivate ? WebSettings.LOAD_NO_CACHE : WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setUserAgentString(isDesktopMode ? DESKTOP_UA : MOBILE_UA);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wv.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        }

        CookieManager.getInstance().setAcceptCookie(!isPrivate);
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, !isPrivate);

        tryAttachDocumentStartShield(tabId, wv);
        tryAttachStreamShield(tabId, wv);

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!shieldsEnabled || request == null || request.getUrl() == null) return null;
                if (shouldBlockRequest(request.getUrl())) {
                    return new WebResourceResponse(
                        "text/plain",
                        "utf-8",
                        204,
                        "Blocked",
                        Collections.emptyMap(),
                        new ByteArrayInputStream(new byte[0])
                    );
                }
                return null;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                emitTabEvent(tabId, url, view.getTitle(), true, 0.25, view.canGoBack(), view.canGoForward());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                // Fallback injection only when WebView lacks DOCUMENT_START_SCRIPT support
                if (!injectedIds.contains(tabId) && !shieldScript.isEmpty() && isYouTubeHost(url)) {
                    view.evaluateJavascript(shieldScript, null);
                }
                if (isYouTubeHost(url)) view.evaluateJavascript(YT_CLEAN_UI, null);
                if (shieldsEnabled && !streamIds.contains(tabId) && !streamScript.isEmpty()) {
                    view.evaluateJavascript(streamScript, null);
                }
                emitTabEvent(tabId, url, view.getTitle(), false, 1.0, view.canGoBack(), view.canGoForward());
            }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                getActivity().runOnUiThread(() -> handleWebPermissionRequest(request));
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(
                String origin,
                GeolocationPermissions.Callback callback
            ) {
                getActivity().runOnUiThread(() -> handleGeolocationRequest(origin, callback));
            }

            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                emitTabEvent(
                    tabId,
                    view.getUrl(),
                    view.getTitle(),
                    newProgress < 100,
                    newProgress / 100.0,
                    view.canGoBack(),
                    view.canGoForward()
                );
            }

            @Override
            public void onReceivedTitle(WebView view, String title) {
                emitTabEvent(tabId, view.getUrl(), title, false, 1.0, view.canGoBack(), view.canGoForward());
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                ViewGroup decor = (ViewGroup) getActivity().getWindow().getDecorView();
                fullscreenView = view;
                fullscreenCallback = callback;
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Gravity.CENTER
                );
                view.setBackgroundColor(Color.BLACK);
                decor.addView(view, lp);
                setImmersive(true);
                if (hostContainer != null) hostContainer.setVisibility(View.GONE);
            }

            @Override
            public void onHideCustomView() {
                exitFullscreenInternal();
            }
        });

        wv.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
            startDownload(tabId, url, userAgent, contentDisposition, mimeType)
        );

        final float edgeSlop = dpToPx(28);
        final float minSwipePx = dpToPx(72);
        final float maxVertPx = dpToPx(48);
        final float[] touchStart = new float[]{-1f, -1f};
        wv.setOnTouchListener((v, ev) -> {
            if (ev.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) {
                touchStart[0] = ev.getX();
                touchStart[1] = ev.getY();
            } else if (ev.getActionMasked() == android.view.MotionEvent.ACTION_UP && touchStart[0] >= 0f) {
                float dx = ev.getX() - touchStart[0];
                float dy = Math.abs(ev.getY() - touchStart[1]);
                int w = v.getWidth();
                boolean fromLeft = touchStart[0] <= edgeSlop;
                boolean fromRight = w > 0 && touchStart[0] >= (w - edgeSlop);
                touchStart[0] = -1f;
                if (dy <= maxVertPx) {
                    if (fromLeft && dx >= minSwipePx && wv.canGoBack()) {
                        wv.goBack();
                    } else if (fromRight && dx <= -minSwipePx && wv.canGoForward()) {
                        wv.goForward();
                    }
                }
            }
            return false;
        });

        if (isPrivate) privateTabIds.add(tabId);
        tabWebViews.put(tabId, wv);
        if (hostContainer != null) {
            hostContainer.addView(
                wv,
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            );
        }
        return wv;
    }

    // Non-YouTube video ads; the script itself exits on YouTube
    private void tryAttachStreamShield(String tabId, WebView wv) {
        if (!shieldsEnabled || streamScript.isEmpty() || streamIds.contains(tabId)) return;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(wv, streamScript, Collections.singleton("*"));
            streamIds.add(tabId);
        }
    }

    @PluginMethod
    public void setStreamScript(PluginCall call) {
        streamScript = call.getString("script", "");
        getActivity().runOnUiThread(() -> {
            for (Map.Entry<String, WebView> entry : tabWebViews.entrySet()) {
                tryAttachStreamShield(entry.getKey(), entry.getValue());
            }
        });
        call.resolve();
    }

    private void tryAttachDocumentStartShield(String tabId, WebView wv) {
        if (shieldScript.isEmpty() || injectedIds.contains(tabId)) return;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(wv, shieldScript, YOUTUBE_ORIGINS);
            injectedIds.add(tabId);
        }
    }

    // Fullscreen video: hide system bars so they never sit on top of the player controls
    private void setImmersive(boolean on) {
        android.view.Window window = getActivity().getWindow();
        androidx.core.view.WindowInsetsControllerCompat bars =
            new androidx.core.view.WindowInsetsControllerCompat(window, window.getDecorView());
        int types = androidx.core.view.WindowInsetsCompat.Type.systemBars();
        if (on) {
            bars.setSystemBarsBehavior(androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            bars.hide(types);
            window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            bars.show(types);
            window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    // Layout-only cleanup, separate from the ad blocker: hide "Open app" banners that cover content
    private static final String YT_CLEAN_UI =
        "(function(){if(document.getElementById('vyro-clean-ui'))return;var s=document.createElement('style');"
        + "s.id='vyro-clean-ui';s.textContent='ytm-app-promo,ytm-mealbar-promo-renderer,.mobile-topbar-header-sign-in-button~ytm-button-renderer,ytm-upsell-dialog-renderer{display:none!important}';"
        + "(document.head||document.documentElement).appendChild(s);"
        + "var t;function h(){t=0;document.querySelectorAll('ytm-mobile-topbar-renderer a,ytm-mobile-topbar-renderer button,header a,header button')"
        + ".forEach(function(e){if(/^\\s*open app\\s*$/i.test(e.textContent))e.style.setProperty('display','none','important');});}"
        + "new MutationObserver(function(){if(!t)t=setTimeout(h,200);}).observe(document.documentElement,{childList:true,subtree:true});h();})()";

    private void exitFullscreenInternal() {
        if (fullscreenView != null) {
            ViewGroup decor = (ViewGroup) getActivity().getWindow().getDecorView();
            decor.removeView(fullscreenView);
            fullscreenView = null;
            setImmersive(false);
        }
        if (fullscreenCallback != null) {
            try {
                fullscreenCallback.onCustomViewHidden();
            } catch (Exception ignored) {}
            fullscreenCallback = null;
        }
        applyLayout();
    }

    private void destroyWebView(WebView wv, boolean isPrivate) {
        try {
            wv.stopLoading();
            if (isPrivate) {
                wv.clearCache(true);
                wv.clearHistory();
                wv.clearFormData();
            }
            if (wv.getParent() instanceof ViewGroup) {
                ((ViewGroup) wv.getParent()).removeView(wv);
            }
            wv.destroy();
        } catch (Exception ignored) {}
    }

    private static boolean hostMatches(String host, String rule) {
        return host.equals(rule) || host.endsWith("." + rule);
    }

    private static boolean isYouTubeHost(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String host = uri.getHost();
        if (host == null) return false;
        host = host.toLowerCase(Locale.US);
        return hostMatches(host, "youtube.com") || hostMatches(host, "youtu.be");
    }

    private static boolean shouldBlockRequest(Uri uri) {
        String host = uri.getHost();
        if (host == null) return false;
        host = host.toLowerCase(Locale.US);
        String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.US);
        String full = uri.toString().toLowerCase(Locale.US);

        // Critical guarantee 1: never block googlevideo.com streams
        if (hostMatches(host, "googlevideo.com")) return false;

        // Dedicated YouTube ad host & ad_break MUST run before core /youtubei/v1/player allowlist
        if (hostMatches(host, "ads.youtube.com")) return true;
        if (hostMatches(host, "youtube.com") || hostMatches(host, "youtu.be")) {
            for (String p : YT_AD_PATHS) {
                if (full.contains(p)) return true;
            }
        }

        // Critical guarantee 2: preserve Google Auth, captions, player scripts, fonts & telemetry
        if (hostMatches(host, "accounts.google.com")
            || hostMatches(host, "ytimg.com")
            || hostMatches(host, "ggpht.com")
            || hostMatches(host, "fonts.gstatic.com")) {
            return false;
        }
        if (hostMatches(host, "youtube.com")
            && (path.startsWith("/s/player/")
                || path.equals("/watch")
                || path.equals("/ptracking")
                || path.startsWith("/api/timedtext")
                || path.startsWith("/api/stats/atr")
                || path.startsWith("/api/stats/playback")
                || path.startsWith("/api/stats/watchtime")
                || path.startsWith("/youtubei/v1/player")
                || path.startsWith("/youtubei/v1/next"))) {
            return false;
        }

        for (String rule : AD_DOMAINS) {
            if (hostMatches(host, rule)) return true;
        }
        for (String rule : TRACKER_DOMAINS) {
            if (hostMatches(host, rule)) return true;
        }
        return false;
    }

    public static void handleAndroidPermissionResult(int requestCode) {
        VyroWebViewPlugin instance = activeInstance;
        if (instance == null || requestCode != WEB_PERMISSION_REQUEST_CODE) return;
        PendingAndroidPermission pending = instance.pendingAndroidPermission;
        instance.pendingAndroidPermission = null;
        if (pending == null) return;

        boolean granted = true;
        for (String permission : pending.permissions) {
            if (ContextCompat.checkSelfPermission(instance.getContext(), permission)
                != PackageManager.PERMISSION_GRANTED) {
                granted = false;
                break;
            }
        }
        if (granted) pending.onGranted.run();
        else pending.onDenied.run();
    }

    public static void handleShortcutIntent(Intent intent) {
        VyroWebViewPlugin instance = activeInstance;
        String url = intent != null ? validShortcutUrl(intent.getStringExtra("vyro_shortcut_url")) : null;
        if (instance == null || url == null) return;
        JSObject payload = new JSObject();
        payload.put("url", url);
        instance.notifyListeners("vyroShortcutOpen", payload);
    }

    private static String validShortcutUrl(String url) {
        if (url == null || url.isEmpty()) return null;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        return uri.getHost() != null
            && ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
            ? url
            : null;
    }

    private String normalizePermissionDomain(String domain) {
        String normalized = domain == null ? "" : domain.toLowerCase(Locale.ROOT);
        return normalized.startsWith("www.") ? normalized.substring(4) : normalized;
    }

    private String getSitePermissionDecision(String domain, String kind) {
        Map<String, String> decisions = sitePermissionDecisions.get(normalizePermissionDomain(domain));
        return decisions != null ? decisions.getOrDefault(kind, "ask") : "ask";
    }

    private void handleWebPermissionRequest(PermissionRequest request) {
        Uri origin = request.getOrigin();
        String domain = origin != null ? normalizePermissionDomain(origin.getHost()) : "";
        String scheme = origin != null ? origin.getScheme() : null;
        String[] resources = request.getResources();
        if (!"https".equalsIgnoreCase(scheme) || resources == null || resources.length == 0) {
            request.deny();
            return;
        }

        boolean ask = false;
        java.util.ArrayList<String> androidPermissions = new java.util.ArrayList<>();
        for (String resource : resources) {
            String kind;
            String androidPermission;
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                kind = "camera";
                androidPermission = Manifest.permission.CAMERA;
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                kind = "microphone";
                androidPermission = Manifest.permission.RECORD_AUDIO;
            } else {
                request.deny();
                return;
            }

            String decision = getSitePermissionDecision(domain, kind);
            if ("deny".equals(decision)) {
                request.deny();
                return;
            }
            if ("ask".equals(decision)) ask = true;
            if (!androidPermissions.contains(androidPermission)) androidPermissions.add(androidPermission);
        }

        Runnable allow = () -> requestAndroidPermission(
            androidPermissions.toArray(new String[0]),
            () -> request.grant(resources),
            request::deny
        );
        if (ask) {
            new AlertDialog.Builder(getActivity())
                .setTitle("Site permission")
                .setMessage(domain + " wants access to " + permissionLabels(resources) + ".")
                .setNegativeButton("Block", (dialog, which) -> request.deny())
                .setPositiveButton("Allow", (dialog, which) -> allow.run())
                .setOnCancelListener(dialog -> request.deny())
                .show();
        } else {
            allow.run();
        }
    }

    private String permissionLabels(String[] resources) {
        java.util.ArrayList<String> labels = new java.util.ArrayList<>();
        for (String resource : resources) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && !labels.contains("camera")) {
                labels.add("camera");
            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) && !labels.contains("microphone")) {
                labels.add("microphone");
            }
        }
        return TextUtils.join(" and ", labels);
    }

    private void handleGeolocationRequest(String origin, GeolocationPermissions.Callback callback) {
        Uri uri = Uri.parse(origin);
        String domain = normalizePermissionDomain(uri.getHost());
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            callback.invoke(origin, false, false);
            return;
        }
        String decision = getSitePermissionDecision(domain, "location");
        if ("deny".equals(decision)) {
            callback.invoke(origin, false, false);
            return;
        }
        Runnable allow = () -> requestAndroidPermission(
            new String[]{Manifest.permission.ACCESS_FINE_LOCATION},
            () -> callback.invoke(origin, true, false),
            () -> callback.invoke(origin, false, false)
        );
        if ("ask".equals(decision)) {
            new AlertDialog.Builder(getActivity())
                .setTitle("Site permission")
                .setMessage(domain + " wants to access your location.")
                .setNegativeButton("Block", (dialog, which) -> callback.invoke(origin, false, false))
                .setPositiveButton("Allow", (dialog, which) -> allow.run())
                .setOnCancelListener(dialog -> callback.invoke(origin, false, false))
                .show();
        } else {
            allow.run();
        }
    }

    private void requestAndroidPermission(String[] permissions, Runnable onGranted, Runnable onDenied) {
        boolean allGranted = true;
        for (String permission : permissions) {
            if (ContextCompat.checkSelfPermission(getContext(), permission)
                != PackageManager.PERMISSION_GRANTED) {
                allGranted = false;
                break;
            }
        }
        if (allGranted) {
            onGranted.run();
            return;
        }
        if (pendingAndroidPermission != null) {
            pendingAndroidPermission.onDenied.run();
        }
        pendingAndroidPermission = new PendingAndroidPermission(permissions, onGranted, onDenied);
        getActivity().requestPermissions(permissions, WEB_PERMISSION_REQUEST_CODE);
    }

    private void startDownload(
        String tabId,
        String url,
        String userAgent,
        String contentDisposition,
        String mimeType
    ) {
        if (privateTabIds.contains(tabId)) {
            Toast.makeText(getContext(), "Downloads are disabled in Private tabs.", Toast.LENGTH_LONG).show();
            return;
        }
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))) {
            Toast.makeText(getContext(), "Only HTTP and HTTPS downloads are supported.", Toast.LENGTH_LONG).show();
            return;
        }

        String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
        DownloadManager manager =
            (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) {
            Toast.makeText(getContext(), "Android download service is unavailable.", Toast.LENGTH_LONG).show();
            return;
        }

        try {
            DownloadManager.Request request = new DownloadManager.Request(uri);
            request.setTitle(filename);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(getContext(), Environment.DIRECTORY_DOWNLOADS, filename);
            if (mimeType != null && !mimeType.isEmpty()) request.setMimeType(mimeType);
            if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null && !cookies.isEmpty()) request.addRequestHeader("Cookie", cookies);

            long downloadId = manager.enqueue(request);
            long startedAt = System.currentTimeMillis();
            monitorDownload(downloadId, filename, url, startedAt);
        } catch (RuntimeException error) {
            Toast.makeText(getContext(), "Could not start download: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void monitorDownload(long downloadId, String filename, String url, long startedAt) {
        Runnable previous = downloadPollers.remove(downloadId);
        if (previous != null) mainHandler.removeCallbacks(previous);

        Runnable poller = new Runnable() {
            @Override
            public void run() {
                DownloadManager manager =
                    (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
                if (manager == null) {
                    downloadPollers.remove(downloadId);
                    return;
                }

                Cursor cursor = null;
                try {
                    cursor = manager.query(new DownloadManager.Query().setFilterById(downloadId));
                    if (cursor == null || !cursor.moveToFirst()) {
                        emitDownloadEvent(downloadId, filename, url, 0, 0, "failed", null, startedAt);
                        downloadPollers.remove(downloadId);
                        return;
                    }

                    long received = cursor.getLong(cursor.getColumnIndexOrThrow(
                        DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR
                    ));
                    long total = cursor.getLong(cursor.getColumnIndexOrThrow(
                        DownloadManager.COLUMN_TOTAL_SIZE_BYTES
                    ));
                    int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    String localUri = cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI));
                    String state;
                    if (status == DownloadManager.STATUS_SUCCESSFUL) {
                        state = "completed";
                    } else if (status == DownloadManager.STATUS_FAILED) {
                        state = "failed";
                    } else if (status == DownloadManager.STATUS_PAUSED) {
                        state = "paused";
                    } else {
                        state = "progressing";
                    }

                    emitDownloadEvent(
                        downloadId,
                        filename,
                        url,
                        Math.max(0, total),
                        Math.max(0, received),
                        state,
                        localUri,
                        startedAt
                    );
                    if (status == DownloadManager.STATUS_SUCCESSFUL || status == DownloadManager.STATUS_FAILED) {
                        downloadPollers.remove(downloadId);
                    } else {
                        mainHandler.postDelayed(this, 900);
                    }
                } catch (RuntimeException error) {
                    emitDownloadEvent(downloadId, filename, url, 0, 0, "failed", null, startedAt);
                    downloadPollers.remove(downloadId);
                } finally {
                    if (cursor != null) cursor.close();
                }
            }
        };
        downloadPollers.put(downloadId, poller);
        mainHandler.post(poller);
    }

    private void emitDownloadEvent(
        long downloadId,
        String filename,
        String url,
        long total,
        long received,
        String state,
        String path,
        long startedAt
    ) {
        int progress = total > 0 ? (int) Math.min(100, Math.round(received * 100.0 / total)) : 0;
        if ("completed".equals(state)) progress = 100;
        JSObject payload = new JSObject();
        payload.put("id", "android-" + downloadId);
        payload.put("filename", filename);
        payload.put("url", url);
        payload.put("sizeBytes", total);
        payload.put("receivedBytes", received);
        payload.put("progress", progress);
        payload.put("state", state);
        if (path != null) payload.put("path", path);
        payload.put("startedAt", startedAt);
        payload.put("canPause", false);
        notifyListeners("vyroDownloadEvent", payload);
    }

    private void emitTabEvent(
        String tabId,
        String url,
        String title,
        boolean isLoading,
        double progress,
        boolean canGoBack,
        boolean canGoForward
    ) {
        JSObject payload = new JSObject();
        payload.put("tabId", tabId);
        if (url != null) payload.put("url", url);
        if (title != null) payload.put("title", title);
        payload.put("isLoading", isLoading);
        payload.put("loadProgress", progress);
        payload.put("canGoBack", canGoBack);
        payload.put("canGoForward", canGoForward);
        notifyListeners("vyroWebTabEvent", payload);
    }

    @PluginMethod
    public void setShieldScript(PluginCall call) {
        String script = call.getString("script", "");
        if (script != null && !script.isEmpty()) {
            shieldScript = script;
            getActivity().runOnUiThread(() -> {
                for (Map.Entry<String, WebView> entry : tabWebViews.entrySet()) {
                    tryAttachDocumentStartShield(entry.getKey(), entry.getValue());
                }
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void setShieldsEnabled(PluginCall call) {
        shieldsEnabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        call.resolve();
    }

    @PluginMethod
    public void setSitePermission(PluginCall call) {
        String domain = normalizePermissionDomain(call.getString("domain", ""));
        String permission = call.getString("permission", "");
        String decision = call.getString("decision", "");
        if (domain.isEmpty()
            || !Arrays.asList("camera", "microphone", "location", "notifications").contains(permission)
            || !Arrays.asList("ask", "allow", "deny").contains(decision)) {
            call.reject("Invalid site permission.");
            return;
        }
        Map<String, String> decisions = sitePermissionDecisions.computeIfAbsent(domain, key -> new HashMap<>());
        decisions.put(permission, decision);
        call.resolve();
    }

    @PluginMethod
    public void saveOfflineSnapshot(PluginCall call) {
        String tabId = call.getString("tabId", "");
        String url = call.getString("url", "");
        String title = call.getString("title", "");
        WebView webView = tabWebViews.get(tabId);
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        if (tabId == null || tabId.isEmpty() || privateTabIds.contains(tabId) || webView == null
            || scheme == null || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
            call.reject("This page cannot be saved for offline use.");
            return;
        }

        File documents = getContext().getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
        if (documents == null) {
            call.reject("Offline storage is unavailable.");
            return;
        }
        File directory = new File(documents, "offline-snapshots");
        if (!directory.exists() && !directory.mkdirs()) {
            call.reject("Could not create offline storage.");
            return;
        }
        File archive = new File(directory, "snapshot-" + UUID.randomUUID() + ".mht");
        webView.saveWebArchive(archive.getAbsolutePath(), false, savedPath -> {
            File savedFile = savedPath != null ? new File(savedPath) : archive;
            if (savedPath == null || !savedFile.isFile() || savedFile.length() == 0) {
                call.reject("Could not save this page for offline use.");
                return;
            }
            JSObject result = new JSObject();
            result.put("path", savedFile.getAbsolutePath());
            result.put("sizeBytes", savedFile.length());
            result.put("title", title);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void openOfflineSnapshot(PluginCall call) {
        try {
            File snapshot = getOfflineSnapshotFile(call.getString("path", ""));
            if (!snapshot.isFile()) {
                call.reject("Offline snapshot was not found.");
                return;
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                snapshot
            );
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(uri, "application/x-mimearchive");
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(viewIntent, "Open offline snapshot"));
            call.resolve();
        } catch (IOException | RuntimeException error) {
            call.reject("Could not open offline snapshot.", error);
        }
    }

    @PluginMethod
    public void deleteOfflineSnapshot(PluginCall call) {
        try {
            File snapshot = getOfflineSnapshotFile(call.getString("path", ""));
            if (snapshot.exists() && !snapshot.delete()) {
                call.reject("Could not delete offline snapshot.");
                return;
            }
            call.resolve();
        } catch (IOException | RuntimeException error) {
            call.reject("Could not delete offline snapshot.", error);
        }
    }

    @PluginMethod
    public void addHomeShortcut(PluginCall call) {
        String title = call.getString("title", "");
        String url = validShortcutUrl(call.getString("url", ""));
        if (url == null) {
            call.reject("Only HTTP and HTTPS pages can be added to the home screen.");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject result = new JSObject();
            result.put("pinned", false);
            call.resolve(result);
            return;
        }
        ShortcutManager shortcutManager =
            (ShortcutManager) getContext().getSystemService(Context.SHORTCUT_SERVICE);
        if (shortcutManager == null || !shortcutManager.isRequestPinShortcutSupported()) {
            JSObject result = new JSObject();
            result.put("pinned", false);
            call.resolve(result);
            return;
        }

        String label = title == null || title.trim().isEmpty() ? Uri.parse(url).getHost() : title.trim();
        if (label.length() > 25) label = label.substring(0, 25);
        Intent launchIntent = new Intent(getContext(), MainActivity.class);
        launchIntent.setAction("org.vyro.browser.OPEN_SHORTCUT");
        launchIntent.putExtra("vyro_shortcut_url", url);
        ShortcutInfo shortcut = new ShortcutInfo.Builder(getContext(), "vyro-" + UUID.randomUUID())
            .setShortLabel(label)
            .setIntent(launchIntent)
            .setIcon(Icon.createWithResource(getContext(), R.mipmap.ic_launcher))
            .build();
        boolean requested = shortcutManager.requestPinShortcut(shortcut, null);
        JSObject result = new JSObject();
        result.put("pinned", requested);
        call.resolve(result);
    }

    @PluginMethod
    public void consumeShortcutUrl(PluginCall call) {
        Intent intent = getActivity().getIntent();
        String url = intent != null ? validShortcutUrl(intent.getStringExtra("vyro_shortcut_url")) : null;
        if (url != null) intent.removeExtra("vyro_shortcut_url");
        JSObject result = new JSObject();
        if (url != null) result.put("url", url);
        call.resolve(result);
    }

    private File getOfflineSnapshotFile(String path) throws IOException {
        File documents = getContext().getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
        if (documents == null) throw new IOException("Offline storage is unavailable.");
        File directory = new File(documents, "offline-snapshots").getCanonicalFile();
        File snapshot = new File(path).getCanonicalFile();
        if (!snapshot.getPath().startsWith(directory.getPath() + File.separator)) {
            throw new IOException("Invalid offline snapshot path.");
        }
        return snapshot;
    }

    @PluginMethod
    public void watchDownload(PluginCall call) {
        Long downloadId = call.getLong("downloadId");
        String filename = call.getString("filename", "");
        String url = call.getString("url", "");
        Long startedAt = call.getLong("startedAt");
        if (downloadId == null || downloadId < 0 || filename == null || url == null) {
            call.reject("Invalid download metadata.");
            return;
        }
        long startTime = startedAt != null ? startedAt : System.currentTimeMillis();
        mainHandler.post(() -> monitorDownload(downloadId, filename, url, startTime));
        call.resolve();
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        Long downloadId = call.getLong("downloadId");
        if (downloadId == null || downloadId < 0) {
            call.reject("Invalid download ID.");
            return;
        }
        Runnable poller = downloadPollers.remove(downloadId);
        if (poller != null) mainHandler.removeCallbacks(poller);
        DownloadManager manager =
            (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        int removed = manager != null ? manager.remove(downloadId) : 0;
        JSObject result = new JSObject();
        result.put("cancelled", removed > 0);
        call.resolve(result);
    }

    @PluginMethod
    public void openDownloads(PluginCall call) {
        try {
            Intent intent = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (RuntimeException error) {
            call.reject("Could not open Android Downloads.", error);
        }
    }

    @PluginMethod
    public void navigate(PluginCall call) {
        String tabId = call.getString("tabId", "");
        String url = call.getString("url", "");
        boolean isPrivate = Boolean.TRUE.equals(call.getBoolean("isPrivate", false));
        boolean isDesktop = Boolean.TRUE.equals(call.getBoolean("isDesktopMode", false));
        if (tabId == null || tabId.isEmpty() || url == null || url.isEmpty()) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (url.startsWith("vyro://")) {
                activeTabId = null;
                applyLayout();
                return;
            }
            activeTabId = tabId;
            WebView wv = getOrCreateWebView(tabId, isPrivate, isDesktop);
            wv.loadUrl(url);
            applyLayout();
        });
        call.resolve();
    }

    @PluginMethod
    public void switchTab(PluginCall call) {
        String tabId = call.getString("tabId", "");
        getActivity().runOnUiThread(() -> {
            activeTabId = (tabId != null && !tabId.isEmpty()) ? tabId : null;
            applyLayout();
        });
        call.resolve();
    }

    @PluginMethod
    public void closeTab(PluginCall call) {
        String tabId = call.getString("tabId", "");
        getActivity().runOnUiThread(() -> {
            WebView wv = tabWebViews.remove(tabId);
            boolean isPrivate = privateTabIds.remove(tabId);
            injectedIds.remove(tabId);
            streamIds.remove(tabId);
            if (wv != null) destroyWebView(wv, isPrivate);
            if (tabId != null && tabId.equals(activeTabId)) activeTabId = null;
            applyLayout();
        });
        call.resolve();
    }

    @PluginMethod
    public void reload(PluginCall call) {
        String tabId = call.getString("tabId", activeTabId);
        getActivity().runOnUiThread(() -> {
            WebView wv = tabId != null ? tabWebViews.get(tabId) : null;
            if (wv != null) wv.reload();
        });
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        String tabId = call.getString("tabId", activeTabId);
        getActivity().runOnUiThread(() -> {
            WebView wv = tabId != null ? tabWebViews.get(tabId) : null;
            if (wv != null) wv.stopLoading();
        });
        call.resolve();
    }

    @PluginMethod
    public void goBack(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean handled = false;
            if (fullscreenView != null) {
                exitFullscreenInternal();
                handled = true;
            } else if (activeTabId != null) {
                WebView wv = tabWebViews.get(activeTabId);
                if (wv != null && wv.canGoBack()) {
                    wv.goBack();
                    handled = true;
                }
            }
            JSObject out = new JSObject();
            out.put("handled", handled);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void goForward(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean handled = false;
            if (activeTabId != null) {
                WebView wv = tabWebViews.get(activeTabId);
                if (wv != null && wv.canGoForward()) {
                    wv.goForward();
                    handled = true;
                }
            }
            JSObject out = new JSObject();
            out.put("handled", handled);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void setDesktopMode(PluginCall call) {
        String tabId = call.getString("tabId", activeTabId);
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> {
            WebView wv = tabId != null ? tabWebViews.get(tabId) : null;
            if (wv != null) {
                wv.getSettings().setUserAgentString(enabled ? DESKTOP_UA : MOBILE_UA);
                wv.reload();
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void setOverlaysOpen(PluginCall call) {
        overlaysOpen = Boolean.TRUE.equals(call.getBoolean("open", false));
        getActivity().runOnUiThread(this::applyLayout);
        call.resolve();
    }

    @PluginMethod
    public void setViewportInsets(PluginCall call) {
        Integer topDp = call.getInt("top", 0);
        Integer bottomDp = call.getInt("bottom", 66);
        cssTop = topDp != null ? topDp : 0;
        cssBottom = bottomDp != null ? bottomDp : 66;
        cssViewport = call.getInt("viewportHeight", 0);
        topInsetPx = dpToPx(topDp != null ? topDp : 0);
        bottomInsetPx = dpToPx(bottomDp != null ? bottomDp : 66);
        getActivity().runOnUiThread(this::applyLayout);
        call.resolve();
    }

    @PluginMethod
    public void execMedia(PluginCall call) {
        String tabId = call.getString("tabId", activeTabId);
        String commandJson = call.getString("commandJson", "");
        getActivity().runOnUiThread(() -> {
            WebView wv = tabId != null ? tabWebViews.get(tabId) : null;
            if (wv != null && commandJson != null && !commandJson.isEmpty()) {
                wv.evaluateJavascript(
                    "window.__vyroExecYouTube ? window.__vyroExecYouTube(" + commandJson + ") : null",
                    null
                );
            }
        });
        call.resolve();
    }
}
