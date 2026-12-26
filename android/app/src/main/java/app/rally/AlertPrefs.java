package app.rally;

import android.content.Context;
import android.content.SharedPreferences;

import app.rally.core.AlertPolicy;

import org.json.JSONException;
import org.json.JSONObject;

/** Ajustes de avisos. Se guardan en el teléfono y el servicio los aplica sin reiniciarse. */
final class AlertPrefs {
    final int toleranceM;
    final AlertPolicy.Rhythm rhythm;
    /** Texto sin tildes ni emojis, para relojes con tipografía limitada. */
    final boolean plain;
    /** Que el teléfono también suene; si no, solo vibra. */
    final boolean sound;
    /** Avisar también como llamada corta, para relojes sin la app de su marca. */
    final boolean call;

    private AlertPrefs(int toleranceM, AlertPolicy.Rhythm rhythm, boolean plain, boolean sound, boolean call) {
        this.toleranceM = Math.max(10, Math.min(200, toleranceM));
        this.rhythm = rhythm;
        this.plain = plain;
        this.sound = sound;
        this.call = call;
    }

    static AlertPrefs load(Context c) {
        SharedPreferences p = prefs(c);
        return new AlertPrefs(p.getInt("tolerance", 20), AlertPolicy.Rhythm.of(p.getString("rhythm", "NORMAL")),
                p.getBoolean("plain", true), p.getBoolean("sound", true), p.getBoolean("call", true));
    }

    static void save(Context c, String json) throws JSONException {
        JSONObject o = new JSONObject(json);
        AlertPrefs old = load(c);
        AlertPrefs a = new AlertPrefs(o.optInt("tolerance", old.toleranceM),
                AlertPolicy.Rhythm.of(o.optString("rhythm", old.rhythm.name())),
                o.optBoolean("plain", old.plain), o.optBoolean("sound", old.sound), o.optBoolean("call", old.call));
        prefs(c).edit().putInt("tolerance", a.toleranceM).putString("rhythm", a.rhythm.name())
                .putBoolean("plain", a.plain).putBoolean("sound", a.sound).putBoolean("call", a.call).apply();
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("alerts", Context.MODE_PRIVATE); }
}
