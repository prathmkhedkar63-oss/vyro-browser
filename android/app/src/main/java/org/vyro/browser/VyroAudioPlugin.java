package org.vyro.browser;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VyroAudio")
public class VyroAudioPlugin extends Plugin {
    public static volatile boolean doubleClickVolumeSkipEnabled = true;
    private static VyroAudioPlugin activeInstance;

    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private MediaSession mediaSession;
    private BroadcastReceiver noisyReceiver;

    private final AudioManager.OnAudioFocusChangeListener focusListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS
            || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            emitAudioEvent("pause", "audio-focus-lost");
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            emitAudioEvent("focus-gained", "audio-focus-gained");
        }
    };

    @Override
    public void load() {
        activeInstance = this;
        Context ctx = getContext();
        audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);

        // Headphone / Bluetooth disconnect auto-pause receiver
        noisyReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                    emitAudioEvent("pause", "audio-becoming-noisy");
                }
            }
        };
        IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ctx.registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            ctx.registerReceiver(noisyReceiver, filter);
        }

        // Background MediaSession for lock screen & notification controls
        mediaSession = new MediaSession(ctx, "VYROAudioSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                emitAudioEvent("play", "media-session");
            }

            @Override
            public void onPause() {
                emitAudioEvent("pause", "media-session");
            }

            @Override
            public void onSkipToNext() {
                emitAudioEvent("next", "media-session");
            }

            @Override
            public void onSkipToPrevious() {
                emitAudioEvent("prev", "media-session");
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    protected void handleOnDestroy() {
        activeInstance = null;
        if (noisyReceiver != null) {
            try {
                getContext().unregisterReceiver(noisyReceiver);
            } catch (IllegalArgumentException ignored) {}
        }
        if (mediaSession != null) {
            mediaSession.release();
        }
    }

    @PluginMethod
    public void requestAudioFocus(PluginCall call) {
        if (audioManager == null) {
            call.resolve();
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setOnAudioFocusChangeListener(focusListener)
                .build();
            audioManager.requestAudioFocus(focusRequest);
        }
        call.resolve();
    }

    @PluginMethod
    public void updateMediaMetadata(PluginCall call) {
        String title = call.getString("title", "VYRO Media");
        String channel = call.getString("channel", "YouTube Native");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));

        if (mediaSession != null) {
            mediaSession.setMetadata(
                new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, channel)
                    .build()
            );
            int state = isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
            long actions = PlaybackState.ACTION_PLAY
                | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            mediaSession.setPlaybackState(
                new PlaybackState.Builder().setState(state, 0L, 1.0f).setActions(actions).build()
            );
        }
        call.resolve();
    }

    @PluginMethod
    public void setDoubleClickVolumeSkip(PluginCall call) {
        doubleClickVolumeSkipEnabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        call.resolve();
    }

    @PluginMethod
    public void setStealth144pMode(PluginCall call) {
        call.resolve();
    }

    public static void dispatchHardwareTrackSkip(String direction) {
        if (activeInstance != null) {
            activeInstance.emitAudioEvent(direction, "volume-double-click");
        }
    }

    private void emitAudioEvent(String action, String source) {
        JSObject payload = new JSObject();
        payload.put("action", action);
        payload.put("source", source);
        notifyListeners("vyroAudioAction", payload);
    }
}
