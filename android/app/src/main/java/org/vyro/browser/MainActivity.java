package org.vyro.browser;

import android.os.Bundle;
import android.content.Intent;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final long DOUBLE_CLICK_WINDOW_MS = 350L;
    private long lastVolUpMs = 0L;
    private long lastVolDownMs = 0L;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VyroAudioPlugin.class);
        registerPlugin(VyroLanternPlugin.class);
        registerPlugin(VyroWebViewPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onBackPressed() {
        if (VyroWebViewPlugin.handleBackPress()) {
            return;
        }
        super.onBackPressed();
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        VyroWebViewPlugin.handleShortcutIntent(intent);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        VyroWebViewPlugin.handleAndroidPermissionResult(requestCode);
    }

    @Override
    public void onStart() {
        super.onStart();
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setCacheMode(WebSettings.LOAD_DEFAULT);
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (VyroAudioPlugin.doubleClickVolumeSkipEnabled) {
            long now = System.currentTimeMillis();
            if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                if (now - lastVolUpMs <= DOUBLE_CLICK_WINDOW_MS) {
                    lastVolUpMs = 0L;
                    VyroAudioPlugin.dispatchHardwareTrackSkip("next");
                    return true;
                }
                lastVolUpMs = now;
            } else if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
                if (now - lastVolDownMs <= DOUBLE_CLICK_WINDOW_MS) {
                    lastVolDownMs = 0L;
                    VyroAudioPlugin.dispatchHardwareTrackSkip("prev");
                    return true;
                }
                lastVolDownMs = now;
            }
        }
        return super.onKeyDown(keyCode, event);
    }
}
