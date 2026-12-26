package app.rally;

import android.content.ComponentName;
import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.telecom.Connection;
import android.telecom.ConnectionRequest;
import android.telecom.ConnectionService;
import android.telecom.DisconnectCause;
import android.telecom.PhoneAccount;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.util.Log;

import androidx.annotation.RequiresApi;

import app.rally.core.WatchText;

/**
 * Hace vibrar el reloj sin la app de su marca. Casi todos los relojes económicos se vinculan como manos
 * libres, y Android les avisa de las llamadas entrantes: aquí se anuncia una llamada interna, y se repite
 * con la distancia al día mientras sigas fuera de la ruta. No marca a nadie, no usa la línea ni queda en el registro de llamadas.
 */
@RequiresApi(26)
public final class WatchCall extends ConnectionService {
    private static final String TAG = "WatchCall";
    private static final long RING_MS = 14000;
    /** Pausa entre llamadas: el reloj muestra la distancia nueva y puede entrar una llamada de verdad. */
    private static final long GAP_MS = 1500;
    /** Contestar o rechazar en el reloj significa «ya lo vi»: descansa y vuelve a insistir. */
    static final long SEEN_MS = 30000;
    private static final Handler HANDLER = new Handler(Looper.getMainLooper());
    private static final Runnable HANG_UP = WatchCall::hangUp;
    private static Ring current;
    private static boolean wanted;
    private static long nextRing;

    /**
     * Mantiene el reloj sonando. Se llama cada segundo mientras sigas fuera; si dejan de llamarla, el aviso
     * en curso se corta solo. No hace nada sin reloj conectado ni durante una llamada de verdad.
     */
    static void ring(Context c, String text, double distM) {
        if (Build.VERSION.SDK_INT < 26 || current != null || SystemClock.elapsedRealtime() < nextRing || !connected(c) || busy(c)) return;
        nextRing = SystemClock.elapsedRealtime() + 3000;   // Android tarda un momento en crear la llamada
        wanted = true;
        try {
            TelecomManager telecom = c.getSystemService(TelecomManager.class);
            PhoneAccountHandle account = new PhoneAccountHandle(new ComponentName(c, WatchCall.class), "avisos");
            telecom.registerPhoneAccount(PhoneAccount.builder(account, "Rally Copilot")
                    .setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED).build());
            Bundle call = new Bundle();
            call.putString("text", WatchText.plain(text));
            Bundle extras = new Bundle();
            extras.putParcelable(TelecomManager.EXTRA_INCOMING_CALL_ADDRESS, Uri.fromParts("tel", WatchText.callNumber(distM), null));
            extras.putBundle(TelecomManager.EXTRA_INCOMING_CALL_EXTRAS, call);
            telecom.addNewIncomingCall(account, extras);
        } catch (RuntimeException e) {      // hay teléfonos y tabletas sin gestor de llamadas
            Log.w(TAG, "No se pudo avisar al reloj", e);
        }
    }

    /** Hay un reloj, casco o manos libres conectado que recibe llamadas. No necesita permiso de Bluetooth. */
    static boolean connected(Context c) {
        for (AudioDeviceInfo d : c.getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_OUTPUTS))
            if (d.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) return true;
        return false;
    }

    private static boolean busy(Context c) {
        return c.getSystemService(AudioManager.class).getMode() != AudioManager.MODE_NORMAL;
    }

    /** Vuelves a la ruta, silencias o terminas: callar ya y dejar listo el próximo desvío. */
    static void stop() {
        wanted = false;
        hangUp();
        nextRing = 0;
    }

    static boolean ringing() { return current != null; }

    /** El corredor lo cortó desde el reloj. */
    static boolean seen() { return nextRing - SystemClock.elapsedRealtime() > 5000; }

    private static void hangUp() {
        HANDLER.removeCallbacks(HANG_UP);
        if (current != null) current.end();
    }

    @Override public Connection onCreateIncomingConnection(PhoneAccountHandle account, ConnectionRequest request) {
        if (!wanted) return Connection.createCanceledConnection();   // ya volviste a la ruta
        hangUp();
        Bundle extras = request.getExtras();
        Bundle nested = extras == null ? null : extras.getBundle(TelecomManager.EXTRA_INCOMING_CALL_EXTRAS);
        String text = nested != null ? nested.getString("text") : extras == null ? null : extras.getString("text");
        Ring ring = new Ring(new WatchSiren(this));
        ring.setConnectionProperties(Connection.PROPERTY_SELF_MANAGED);
        ring.setAddress(request.getAddress(), TelecomManager.PRESENTATION_ALLOWED);
        ring.setCallerDisplayName(text == null ? "Rally Copilot" : text, TelecomManager.PRESENTATION_ALLOWED);
        ring.setRinging();
        current = ring;
        ring.siren.start();
        HANDLER.postDelayed(HANG_UP, RING_MS);
        return ring;
    }

    @Override public void onCreateIncomingConnectionFailed(PhoneAccountHandle account, ConnectionRequest request) {
        Log.w(TAG, "Android no aceptó el aviso como llamada");
    }

    private static final class Ring extends Connection {
        final WatchSiren siren;
        Ring(WatchSiren siren) { this.siren = siren; }

        void end() {
            siren.stop();
            if (current == this) {
                current = null;
                nextRing = SystemClock.elapsedRealtime() + GAP_MS;
            }
            if (getState() == STATE_DISCONNECTED) return;
            setDisconnected(new DisconnectCause(DisconnectCause.CANCELED));
            destroy();
        }
        private void seenOnWatch() { end(); nextRing = SystemClock.elapsedRealtime() + SEEN_MS; }
        @Override public void onAnswer() { seenOnWatch(); }
        @Override public void onReject() { seenOnWatch(); }
        @Override public void onDisconnect() { end(); }
        @Override public void onAbort() { end(); }
    }
}
