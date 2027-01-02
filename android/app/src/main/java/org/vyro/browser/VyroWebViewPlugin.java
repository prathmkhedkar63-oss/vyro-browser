package org.vyro.browser;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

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
