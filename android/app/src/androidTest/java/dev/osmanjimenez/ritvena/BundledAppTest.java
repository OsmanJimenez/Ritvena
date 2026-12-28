package dev.osmanjimenez.ritvena;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.SystemClock;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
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
    private void screenshot(ActivityScenario<MainActivity> scenario, String name) throws Exception {
        var inst = InstrumentationRegistry.getInstrumentation();
        File target = new File(inst.getTargetContext().getFilesDir(), "qa");
        target.mkdirs();
        eval(scenario, "window.__qaComposedFrame=false;requestAnimationFrame(()=>requestAnimationFrame(()=>window.__qaComposedFrame=true));true");
        waitFor(scenario, "window.__qaComposedFrame===true");
        long end = SystemClock.elapsedRealtime() + 10000;
        while (SystemClock.elapsedRealtime() < end) {
            SystemClock.sleep(500);
            Bitmap image = inst.getUiAutomation().takeScreenshot();
            if (image == null) continue;
            try {
                var root = inst.getUiAutomation().getRootInActiveWindow();
                boolean foreground = root != null && "dev.osmanjimenez.ritvena".equals(String.valueOf(root.getPackageName()));
                // The real home screen has contrasted text/cards within this
                // region. A white loading frame or system overlay is no evidence.
                double deviation = interiorDeviation(image);
                if (foreground && deviation > 10) {
                    try (FileOutputStream out = new FileOutputStream(new File(target, name + ".png"))) {
                        assertTrue(image.compress(Bitmap.CompressFormat.PNG, 100, out));
                    }
                    System.out.println("Verified composed nonblank app screenshot " + name + ", interior deviation=" + deviation);
                    return;
                }
            } finally { image.recycle(); }
        }
        fail("Mandatory real nonblank foreground screenshot unavailable: " + name);
    }

    private static double interiorDeviation(Bitmap bitmap) {
        double sum=0, squares=0; long count=0;
        int w=bitmap.getWidth(), h=bitmap.getHeight();
        for (int y=h/6; y<h*5/6; y+=8) {
            for (int x=w/10; x<w*9/10; x+=8) {
                int p=bitmap.getPixel(x,y);
                double l=(54*((p>>>16)&255)+183*((p>>>8)&255)+19*(p&255))/256.0;
                sum+=l; squares+=l*l; count++;
            }
        }
        if (count==0) return 0;
        return Math.sqrt(Math.max(0,squares/count-(sum/count)*(sum/count)));
    }

    private static double interiorLuminance(Bitmap bitmap) {
        long sum = 0, count = 0;
        // Exclude Android bars/status clock; sample actual app content.
        int w = bitmap.getWidth(), h = bitmap.getHeight();
        for (int y = h / 6; y < h * 5 / 6; y += 8) {
            for (int x = w / 10; x < w * 9 / 10; x += 8) {
                int p = bitmap.getPixel(x, y);
                sum += (54 * ((p >>> 16) & 255) + 183 * ((p >>> 8) & 255) + 19 * (p & 255)) / 256;
                count++;
            }
        }
        return (double) sum / Math.max(1, count);
    }

    private void optionalDarkScreenshot(ActivityScenario<MainActivity> scenario) throws Exception {
        var inst = InstrumentationRegistry.getInstrumentation();
        File folder = new File(inst.getTargetContext().getFilesDir(), "qa");
        File output = new File(folder, "04-dark-split.png");
        if (output.exists()) assertTrue("Remove stale screenshot", output.delete());
        Bitmap light = BitmapFactory.decodeFile(new File(folder, "03-split.png").getAbsolutePath());
        assertNotNull("Required light screenshot", light);
        try {
            double reference = interiorLuminance(light);
            eval(scenario, "window.__qaDarkFrame=false;requestAnimationFrame(()=>requestAnimationFrame(()=>window.__qaDarkFrame=true));true");
            long framesDeadline = SystemClock.elapsedRealtime() + 3000;
            boolean framed = false;
            while (SystemClock.elapsedRealtime() < framesDeadline) {
                if ("true".equals(eval(scenario, "window.__qaDarkFrame===true&&document.documentElement.dataset.atrTheme==='dark'"))) { framed = true; break; }
                SystemClock.sleep(250);
            }
            if (!framed) {
                System.out.println("Optional dark screenshot unavailable: compositor did not acknowledge two frame callbacks.");
                return;
            }
            long end = SystemClock.elapsedRealtime() + 6000;
            while (SystemClock.elapsedRealtime() < end) {
                SystemClock.sleep(500);
                Bitmap dark = inst.getUiAutomation().takeScreenshot();
                if (dark == null) continue;
                try {
                    double brightness = interiorLuminance(dark);
                    var root = inst.getUiAutomation().getRootInActiveWindow();
                    boolean foreground = root != null && "dev.osmanjimenez.ritvena".equals(String.valueOf(root.getPackageName()));
                    if (foreground && dark.getWidth() == light.getWidth() && dark.getHeight() == light.getHeight()
                            && !dark.sameAs(light) && brightness < reference - 18) {
                        try (FileOutputStream out = new FileOutputStream(output)) {
                            assertTrue(dark.compress(Bitmap.CompressFormat.PNG, 100, out));
                        }
                        System.out.println("Optional dark screenshot verified actual app luminance " + reference + " -> " + brightness);
                        return;
                    }
                } finally { dark.recycle(); }
            }
            System.out.println("Optional dark screenshot unavailable: theme DOM passed but a distinct darker compositor frame was not observed.");
        } finally { light.recycle(); }
    }

    @Test public void localRuntimeAndBack() throws Exception {
        var context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("dev.osmanjimenez.ritvena", context.getPackageName());
        assertEquals(PackageManager.PERMISSION_DENIED,context.checkSelfPermission(Manifest.permission.INTERNET));
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            waitFor(scenario,"!!document.querySelector('rv-root h1') && location.origin==='https://localhost'");
            waitFor(scenario,"document.documentElement.dataset.native==='true' && !document.querySelector('pwa-install')");
            screenshot(scenario, "01-home");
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
            screenshot(scenario, "02-trim");
            eval(scenario,"document.querySelector('a[href*=\"/split\"]').click(); true");
            waitFor(scenario,"location.hash.includes('/split') && !!document.querySelector('video')");
            screenshot(scenario, "03-split");
            eval(scenario,"document.querySelector('button[aria-label^=\"Cambiar tema\"]').click(); document.querySelector('button[aria-label^=\"Cambiar tema\"]').click(); true");
            waitFor(scenario,"document.documentElement.dataset.atrTheme==='dark'");
            optionalDarkScreenshot(scenario);
        }
    }
}
