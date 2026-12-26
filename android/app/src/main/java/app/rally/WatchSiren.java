package app.rally;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.RequiresApi;

/**
 * Sirena por el altavoz del reloj mientras dura el aviso como llamada. Arranca muda y solo sube el volumen
 * al confirmar que el sonido sale por el Bluetooth de llamadas: nunca debe sonar por el teléfono.
 */
@RequiresApi(26)
final class WatchSiren {
    private static final int RATE = 16000;
    private static final long CHECK_MS = 300;
    private static final int CHECKS = 15;      // la conexión de audio tarda entre medio segundo y dos

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Context ctx;
    private AudioTrack track;
    private int checks;
    private final Runnable check = this::confirmRoute;

    WatchSiren(Context c) { ctx = c.getApplicationContext(); }

    void start() {
        AudioDeviceInfo watch = null;
        for (AudioDeviceInfo d : ctx.getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_OUTPUTS))
            if (d.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) watch = d;
        if (watch == null) return;
        try {
            short[] pcm = tone();
            track = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(pcm.length * 2).build();
            track.write(pcm, 0, pcm.length);
            track.setLoopPoints(0, pcm.length, -1);
            track.setVolume(0f);
            track.setPreferredDevice(watch);
            track.play();
            handler.postDelayed(check, CHECK_MS);
        } catch (RuntimeException e) {
            Log.w("WatchCall", "Sin sirena en el reloj", e);
            stop();
        }
    }

    private void confirmRoute() {
        if (track == null) return;
        AudioDeviceInfo out = track.getRoutedDevice();
        boolean onWatch = out != null && out.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO;
        track.setVolume(onWatch ? 1f : 0f);
        if (onWatch && checks < CHECKS) Log.i("WatchCall", "Sirena en el reloj");
        if (onWatch) checks = CHECKS;
        else if (++checks > CHECKS) { stop(); return; }
        handler.postDelayed(check, CHECK_MS);      // si el reloj se desconecta, callar al momento
    }

    void stop() {
        handler.removeCallbacks(check);
        if (track != null) track.release();
        track = null;
    }

    /** Dos tonos alternos cada cuarto de segundo, los que mejor da un altavoz pequeño. */
    private static short[] tone() {
        short[] pcm = new short[RATE / 2];
        for (int i = 0; i < pcm.length; i++) {
            double hz = i < pcm.length / 2 ? 1400 : 2200;
            pcm[i] = (short) (Math.max(-1, Math.min(1, 2 * Math.sin(2 * Math.PI * hz * i / RATE))) * 30000);
        }
        return pcm;
    }
}
