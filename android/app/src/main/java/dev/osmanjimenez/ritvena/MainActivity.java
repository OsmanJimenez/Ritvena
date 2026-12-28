package dev.osmanjimenez.ritvena;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import java.io.File;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(RitvenaExportPlugin.class);
        if (BuildConfig.PHOTOLAYRA_OTA_ENABLED) {
            try {
                Class<? extends Plugin> ota = Class.forName("dev.osmanjimenez.ritvena.ota.PhotoLayraOtaPlugin").asSubclass(Plugin.class);
                registerPlugin(ota);
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException("Enabled Ritvena OTA plugin missing", e);
            }
        }
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Retain recent shares, prune only our private cache exports older than a day.
        new Thread(() -> {
            File parent = new File(getCacheDir(), "ritvena-export");
            File[] entries = parent.listFiles();
            if (entries != null) for (File dir : entries) {
                if (dir.lastModified() < System.currentTimeMillis() - 86400000L) deleteTree(dir);
            }
        }, "ritvena-cache-clean").start();
    }
    private void deleteTree(File node) {
        File[] children = node.listFiles();
        if (children != null) for (File child : children) deleteTree(child);
        node.delete();
    }
}
