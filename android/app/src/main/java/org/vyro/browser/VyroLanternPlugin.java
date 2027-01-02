package org.vyro.browser;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VyroLantern")
public class VyroLanternPlugin extends Plugin {
    private static final String LANTERN_PACKAGE = "org.getlantern.lantern";
    private static final String INSTALL_URL = "https://lantern.io/download";

    @PluginMethod
    public void open(PluginCall call) {
        Intent launchIntent = getContext().getPackageManager().getLaunchIntentForPackage(LANTERN_PACKAGE);
        JSObject result = new JSObject();
        result.put("platformSupported", true);
        result.put("appInstalled", launchIntent != null);
        result.put("launchRequested", false);
        result.put("installUrl", INSTALL_URL);

        if (launchIntent == null) {
            call.resolve(result);
            return;
        }

        try {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(launchIntent);
            result.put("launchRequested", true);
            call.resolve(result);
        } catch (ActivityNotFoundException error) {
            call.reject("Lantern is installed but could not be opened.", error);
        }
    }
}
