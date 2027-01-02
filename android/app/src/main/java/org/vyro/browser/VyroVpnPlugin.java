package org.vyro.browser;

import android.app.Activity;
import android.content.Intent;
import android.net.VpnService;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.wireguard.android.backend.GoBackend;
import com.wireguard.android.backend.Tunnel;
import com.wireguard.config.Config;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "VyroVpn")
public class VyroVpnPlugin extends Plugin {
    private static final String CONFIG_FILENAME = "vyro-wg.conf";
    private static final String TUNNEL_NAME = "vyro";
    private static final int MAX_CONFIG_LENGTH = 65536;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Tunnel tunnel = new Tunnel() {
        @Override
        public String getName() {
            return TUNNEL_NAME;
        }

        @Override
        public void onStateChange(State newState) {}
    };

    private GoBackend backend;

    @PluginMethod
    public void getStatus(PluginCall call) {
        executor.execute(() -> {
            try {
                call.resolve(status());
            } catch (Exception error) {
                call.reject("Unable to read VPN status: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void saveConfig(PluginCall call) {
        String configText = call.getString("config");
        if (configText == null || configText.trim().isEmpty()) {
            call.reject("Choose a non-empty WireGuard configuration.");
            return;
        }
        if (configText.length() > MAX_CONFIG_LENGTH) {
            call.reject("WireGuard configuration exceeds the 64 KiB limit.");
            return;
        }
        if (Pattern.compile("(?im)^\\s*(PreUp|PostUp|PreDown|PostDown|SaveConfig)\\s*=").matcher(configText).find()) {
            call.reject("WireGuard command hooks are not supported for safety.");
            return;
        }

        executor.execute(() -> {
            try {
                if (isConnected()) {
                    call.reject("Disconnect the VPN before replacing its configuration.");
                    return;
                }
                Config.parse(new ByteArrayInputStream(configText.getBytes(StandardCharsets.UTF_8)));
                File configFile = getConfigFile();
                File parent = configFile.getParentFile();
                if (parent == null || (!parent.exists() && !parent.mkdirs())) {
                    throw new IllegalStateException("Unable to create the private VPN config directory.");
                }
                try (FileOutputStream output = new FileOutputStream(configFile, false)) {
                    output.write(configText.getBytes(StandardCharsets.UTF_8));
                }
                call.resolve(status());
            } catch (Exception error) {
                call.reject("Unable to save WireGuard configuration: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("VPN enabled must be true or false.");
            return;
        }
        if (enabled) {
            Intent permissionIntent = VpnService.prepare(getContext());
            if (permissionIntent != null) {
                startActivityForResult(call, permissionIntent, "onVpnPermissionResult");
                return;
            }
            connect(call);
            return;
        }
        disconnect(call);
    }

    @ActivityCallback
    private void onVpnPermissionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("Android VPN permission was not granted.");
            return;
        }
        connect(call);
    }

    private void connect(PluginCall call) {
        executor.execute(() -> {
            try {
                File configFile = getConfigFile();
                if (!configFile.isFile()) {
                    call.reject("Import a WireGuard configuration before connecting.");
                    return;
                }
                Config config;
                try (FileInputStream input = new FileInputStream(configFile)) {
                    config = Config.parse(input);
                }
                getBackend().setState(tunnel, Tunnel.State.UP, config);
                call.resolve(status());
            } catch (Exception error) {
                call.reject("Unable to connect WireGuard VPN: " + error.getMessage());
            }
        });
    }

    private void disconnect(PluginCall call) {
        executor.execute(() -> {
            try {
                if (backend != null && backend.getState(tunnel) == Tunnel.State.UP) {
                    backend.setState(tunnel, Tunnel.State.DOWN, null);
                }
                call.resolve(status());
            } catch (Exception error) {
                call.reject("Unable to disconnect WireGuard VPN: " + error.getMessage());
            }
        });
    }

    private JSObject status() {
        boolean connected = isConnected();
        JSObject result = new JSObject();
        result.put("platformSupported", true);
        result.put("configured", getConfigFile().isFile());
        result.put("connected", connected);
        result.put("clientInstalled", true);
        result.put("serviceInstalled", connected);
        if (!getConfigFile().isFile()) {
            result.put("message", "Import a WireGuard .conf supplied by your VPN provider.");
        }
        return result;
    }

    private boolean isConnected() {
        return backend != null && backend.getState(tunnel) == Tunnel.State.UP;
    }

    private GoBackend getBackend() {
        if (backend == null) {
            backend = new GoBackend(getContext().getApplicationContext());
        }
        return backend;
    }

    private File getConfigFile() {
        return new File(getContext().getNoBackupFilesDir(), CONFIG_FILENAME);
    }
}
