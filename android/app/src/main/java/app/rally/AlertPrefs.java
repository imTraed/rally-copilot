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

    private AlertPrefs(int toleranceM, AlertPolicy.Rhythm rhythm, boolean plain, boolean sound) {
        this.toleranceM = Math.max(20, Math.min(200, toleranceM));
        this.rhythm = rhythm;
        this.plain = plain;
        this.sound = sound;
    }

    static AlertPrefs load(Context c) {
        SharedPreferences p = prefs(c);
        return new AlertPrefs(p.getInt("tolerance", 40), AlertPolicy.Rhythm.of(p.getString("rhythm", "NORMAL")),
                p.getBoolean("plain", true), p.getBoolean("sound", true));
    }

    static void save(Context c, String json) throws JSONException {
        JSONObject o = new JSONObject(json);
        AlertPrefs old = load(c);
        AlertPrefs a = new AlertPrefs(o.optInt("tolerance", old.toleranceM),
                AlertPolicy.Rhythm.of(o.optString("rhythm", old.rhythm.name())),
                o.optBoolean("plain", old.plain), o.optBoolean("sound", old.sound));
        prefs(c).edit().putInt("tolerance", a.toleranceM).putString("rhythm", a.rhythm.name())
                .putBoolean("plain", a.plain).putBoolean("sound", a.sound).apply();
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("alerts", Context.MODE_PRIVATE); }
}
