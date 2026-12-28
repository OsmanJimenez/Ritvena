package dev.osmanjimenez.ritvena;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

@CapacitorPlugin(name = "RitvenaExport")
public class RitvenaExportPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile Uri fixtureSavedUri;
    Uri takeFixtureSavedUri() {
        if (!BuildConfig.PHOTOLAYRA_OTA_FIXTURE) throw new SecurityException("Fixture unavailable");
        Uri v=fixtureSavedUri;fixtureSavedUri=null;return v;
    }

    private File input(String path) throws IOException {
        if (path == null) throw new IOException("Missing path");
        File root = new File(getContext().getCacheDir(), "ritvena-export").getCanonicalFile();
        File source = new File(getContext().getCacheDir(), path).getCanonicalFile();
        if (!source.getPath().startsWith(root.getPath() + File.separator) ||
                !source.isFile() || source.length() == 0)
            throw new IOException("Invalid private cache file");
        return source;
    }

    @PluginMethod
    public void saveAs(PluginCall call) {
        try {
            File source = input(call.getString("path"));
            String name = call.getString("filename", source.getName());
            String mime = call.getString("mime", "application/octet-stream");
            if (!name.equals(source.getName()) || !mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) {
                call.reject("Invalid export arguments"); return;
            }
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(mime);
            intent.putExtra(Intent.EXTRA_TITLE, name);
            startActivityForResult(call, intent, "savedDocument");
        } catch (Exception error) {
            call.reject("No se pudo abrir el selector de archivos.");
        }
    }

    @ActivityCallback
    private void savedDocument(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            JSObject response = new JSObject(); response.put("saved", false); call.resolve(response); return;
        }
        io.execute(() -> {
            try (FileInputStream from = new FileInputStream(input(call.getString("path")));
                 OutputStream to = getContext().getContentResolver().openOutputStream(uri, "w")) {
                if (to == null) throw new IOException("No output stream");
                byte[] buffer = new byte[128 * 1024];
                int count;
                while ((count = from.read(buffer)) != -1) to.write(buffer, 0, count);
                to.flush();
            } catch (Exception error) {
                call.reject("No se pudo guardar el archivo en la ubicación elegida."); return;
            }
            if(BuildConfig.PHOTOLAYRA_OTA_FIXTURE)fixtureSavedUri=uri;
            JSObject response = new JSObject(); response.put("saved", true); call.resolve(response);
        });
    }
}
