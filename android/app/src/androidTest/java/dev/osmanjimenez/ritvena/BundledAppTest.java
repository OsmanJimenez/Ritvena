package dev.osmanjimenez.ritvena;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.SystemClock;
import android.graphics.Bitmap;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class BundledAppTest {
    private String eval(ActivityScenario<MainActivity> scenario, String js) throws InterruptedException {
        AtomicReference<String> value = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        scenario.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(js, result -> {
            value.set(result); done.countDown();
        }));
        assertTrue("WebView callback timeout", done.await(10, TimeUnit.SECONDS));
        return value.get();
    }
    private void waitFor(ActivityScenario<MainActivity> scenario,String js) throws InterruptedException {
        long deadline = SystemClock.elapsedRealtime() + 60000;
        String value;
        do {
            value = eval(scenario, js);
            if ("true".equals(value)) return;
            SystemClock.sleep(500);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail("Condition not met in real Android WebView: " + js + "; last=" + value);
    }
    private void screenshot(String name) throws Exception {
        var inst = InstrumentationRegistry.getInstrumentation();
        File target = new File(inst.getTargetContext().getFilesDir(), "qa");
        target.mkdirs();
        Bitmap image = inst.getUiAutomation().takeScreenshot();
        assertNotNull(image);
        try (FileOutputStream out = new FileOutputStream(new File(target, name + ".png"))) {
            assertTrue(image.compress(Bitmap.CompressFormat.PNG, 100, out));
        } finally { image.recycle(); }
    }
    @Test public void localRuntimeAndBack() throws Exception {
        var context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("dev.osmanjimenez.ritvena", context.getPackageName());
        assertEquals(PackageManager.PERMISSION_DENIED,context.checkSelfPermission(Manifest.permission.INTERNET));
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            waitFor(scenario,"!!document.querySelector('rv-root h1') && location.origin==='https://localhost'");
            waitFor(scenario,"document.documentElement.dataset.native==='true' && !document.querySelector('pwa-install')");
            screenshot("01-home");
            eval(scenario,"document.querySelector('a[href*=\"/trim\"]').click(); true");
            waitFor(scenario,"location.hash.includes('/trim')");
            scenario.onActivity(activity -> activity.getOnBackPressedDispatcher().onBackPressed());
            waitFor(scenario,"!location.hash.includes('/trim') && !!document.querySelector('rv-root h1')");
            String encoded;
            try (InputStream data = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("paisaje-demo.mp4")) {
                encoded = Base64.encodeToString(data.readAllBytes(), Base64.NO_WRAP);
            }
            String importScript = "(()=>{const b=Uint8Array.from(atob('" + encoded + "'), c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([b],'paisaje-demo.mp4',{type:'video/mp4'}));const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()";
            assertEquals("true",eval(scenario,importScript));
            waitFor(scenario,"location.hash.includes('/trim') && !!document.querySelector('video')");
            screenshot("02-trim");
            eval(scenario,"document.querySelector('a[href*=\"/split\"]').click(); true");
            waitFor(scenario,"location.hash.includes('/split') && !!document.querySelector('video')");
            screenshot("03-split");
            eval(scenario,"document.querySelector('button[aria-label^=\"Cambiar tema\"]').click(); document.querySelector('button[aria-label^=\"Cambiar tema\"]').click(); true");
            waitFor(scenario,"document.documentElement.dataset.atrTheme==='dark'");
            screenshot("04-dark-split");
        }
    }
}
