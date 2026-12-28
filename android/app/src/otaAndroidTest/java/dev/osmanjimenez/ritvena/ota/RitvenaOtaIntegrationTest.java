package dev.osmanjimenez.ritvena.ota;

import android.Manifest;
import android.app.Instrumentation;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Base64;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import dev.osmanjimenez.ritvena.BuildConfig;
import dev.osmanjimenez.ritvena.MainActivity;
import dev.osmanjimenez.ritvena.OtaQaExportProbe;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Tests the real native OTA facade, streaming/framing and patched Capgo
 * installer against ephemeral encrypted signed fixtures from the test APK.
 * The instrumented loopback connector is native-test-only and never ships
 * in the production app; production direct TLS transport remains fixed-host. */
@RunWith(AndroidJUnit4.class)
public class RitvenaOtaIntegrationTest {
    private static final Instrumentation inst=InstrumentationRegistry.getInstrumentation();
    private String eval(ActivityScenario<MainActivity> scenario,String js)throws Exception {
        AtomicReference<String> value=new AtomicReference<>();CountDownLatch done=new CountDownLatch(1);
        scenario.onActivity(a->a.getBridge().getWebView().evaluateJavascript(js,r->{value.set(r);done.countDown();}));
        assertTrue("WebView evaluation callback",done.await(12,TimeUnit.SECONDS));return value.get();
    }
    private void waitFor(ActivityScenario<MainActivity> scenario,String js)throws Exception {
        long end=SystemClock.elapsedRealtime()+60000;String result="";
        while(SystemClock.elapsedRealtime()<end){
            try{result=eval(scenario,js);if("true".equals(result))return;}catch(IllegalStateException ignored){}
            SystemClock.sleep(250);
        }
        try{
            System.out.println("OTA failure UI: "+eval(scenario,"document.body?.innerText?.slice(0,1800)"));
            System.out.println("OTA failure metadata: "+eval(scenario,"JSON.stringify({origin:location.origin,hash:location.hash,marker:document.querySelector('meta[name=ritvena-ota-fixture]')?.content,theme:document.documentElement.dataset.atrTheme,savedTheme:localStorage.getItem('ritvena-theme-mode'),themeButton:document.querySelector('button[aria-label^=\\\"Cambiar tema\\\"]')?.getAttribute('aria-label'),checkDisabled:document.querySelector('[data-ota-check]')?.disabled,hidden:document.hidden})"));
        }catch(Exception ignored){}
        fail("OTA WebView condition not met: "+js+" last="+result);
    }
    private void committedFrame(ActivityScenario<MainActivity> scenario)throws Exception {
        CountDownLatch committed=new CountDownLatch(1);
        scenario.onActivity(a->a.getBridge().getWebView().postVisualStateCallback(
            SystemClock.uptimeMillis(),new android.webkit.WebView.VisualStateCallback(){
                @Override public void onComplete(long requestId){committed.countDown();}
            }));
        assertTrue("WebView committed frame",committed.await(12,TimeUnit.SECONDS));
    }
    private void readyForInput(ActivityScenario<MainActivity> scenario)throws Exception {
        status(scenario);
        waitFor(scenario,"!!document.querySelector('[data-ota-check]:not([disabled])')&&!document.hidden");
        committedFrame(scenario);
    }
    private void tap(ActivityScenario<MainActivity> scenario,String selector)throws Exception {
        String q=JSONObject.quote(selector);
        assertEquals("true",eval(scenario,"(()=>{const e=document.querySelector("+q+");if(!e)return false;e.scrollIntoView({block:'center',behavior:'instant'});return true})()"));
        committedFrame(scenario);
        SystemClock.sleep(400);
        JSONArray rect=new JSONArray(eval(scenario,"(()=>{const e=document.querySelector("+q+");const r=e.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return [x,y,devicePixelRatio,e.contains(document.elementFromPoint(x,y))]})()"));
        assertTrue("OTA tap target visible "+selector+" "+rect,rect.getBoolean(3));
        int[] origin=new int[2];scenario.onActivity(a->a.getBridge().getWebView().getLocationOnScreen(origin));
        float x=(float)(origin[0]+rect.getDouble(0)*rect.getDouble(2)),y=(float)(origin[1]+rect.getDouble(1)*rect.getDouble(2));
        long t=SystemClock.uptimeMillis();
        MotionEvent down=MotionEvent.obtain(t,t,MotionEvent.ACTION_DOWN,x,y,0),up=MotionEvent.obtain(t,t+60,MotionEvent.ACTION_UP,x,y,0);
        down.setSource(InputDevice.SOURCE_TOUCHSCREEN);up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        try{assertTrue(inst.getUiAutomation().injectInputEvent(down,true));SystemClock.sleep(60);assertTrue(inst.getUiAutomation().injectInputEvent(up,true));}finally{down.recycle();up.recycle();}
    }
    private void connectFixture(ActivityScenario<MainActivity> s,FixtureServer server){
        s.onActivity(a->{
            PhotoLayraOtaPlugin p=(PhotoLayraOtaPlugin)a.getBridge().getPlugin("PhotoLayraOta").getInstance();
            assertNotNull(p);p.setFixtureConnector(server::open);
        });
    }
    private static byte[] readAll(InputStream in)throws IOException {
        try(InputStream source=in;ByteArrayOutputStream dest=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];int n;while((n=source.read(buf))!=-1){dest.write(buf,0,n);if(dest.size()>11*1024*1024)throw new IOException("fixture bound");}return dest.toByteArray();
        }
    }
    private static final class FixtureServer implements Closeable {
        enum Mode {GOOD,BAD,TAMPER_MANIFEST,TAMPER_BUNDLE}
        final byte[] goodManifest,goodBundle,badManifest,badBundle;
        final ServerSocket listener; final Thread thread;
        volatile Mode mode=Mode.GOOD;volatile int manifestRequests,redirectRequests,bundleRequests;
        FixtureServer()throws Exception{
            var assets=inst.getContext().getAssets();
            goodManifest=readAll(assets.open("ota-fixtures/good-manifest.json"));goodBundle=readAll(assets.open("ota-fixtures/good.zip.enc"));
            badManifest=readAll(assets.open("ota-fixtures/bad-manifest.json"));badBundle=readAll(assets.open("ota-fixtures/bad.zip.enc"));
            listener=new ServerSocket(0,6,InetAddress.getByName("127.0.0.1"));
            thread=new Thread(()->{while(!listener.isClosed())try(Socket peer=listener.accept()){serve(peer);}catch(IOException e){if(!listener.isClosed())System.out.println("OTA fixture socket: "+e.getClass().getSimpleName());}},"ritvena-ota-fixture-server");
            thread.setDaemon(true);thread.start();
        }
        OtaTransport.Response open(URI url)throws IOException{
            String path;
            if(url.equals(OtaTransport.MANIFEST_URI))path="/manifest";
            else if("github.com".equals(url.getHost()))path="/redirect";
            else if("release-assets.githubusercontent.com".equals(url.getHost()))path="/payload";
            else throw new IOException("unexpected fixture origin");
            Socket socket=new Socket();socket.connect(new InetSocketAddress("127.0.0.1",listener.getLocalPort()),10000);socket.setSoTimeout(10000);
            try{
                socket.getOutputStream().write(("GET "+path+" HTTP/1.1\r\nHost: fixture.local\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                socket.getOutputStream().flush();
                return OtaTransport.parseHttp(new BufferedInputStream(socket.getInputStream()),socket);
            }catch(IOException e){socket.close();throw e;}
        }
        private void serve(Socket peer)throws IOException{
            peer.setSoTimeout(10000);BufferedReader request=new BufferedReader(new InputStreamReader(peer.getInputStream(),StandardCharsets.US_ASCII));
            String line=request.readLine();if(line==null)return;
            String header;do{header=request.readLine();}while(header!=null&&!header.isEmpty());
            String path=line.split(" ")[1];OutputStream out=peer.getOutputStream();Mode selected=mode;
            if(path.equals("/redirect")){
                redirectRequests++;
                out.write(("HTTP/1.1 302 Found\r\nLocation: https://release-assets.githubusercontent.com/ritvena-qa/bundle.zip.enc?fixture=1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));out.flush();return;
            }
            byte[] payload;
            if(path.equals("/manifest")){manifestRequests++;payload=(selected==Mode.BAD?badManifest:goodManifest).clone();if(selected==Mode.TAMPER_MANIFEST)payload[payload.length/2]^=1;}
            else if(path.equals("/payload")){bundleRequests++;payload=(selected==Mode.BAD?badBundle:goodBundle).clone();if(selected==Mode.TAMPER_BUNDLE)payload[payload.length/2]^=1;}
            else throw new IOException("unexpected fixture path");
            out.write(("HTTP/1.1 200 OK\r\nContent-Length: "+payload.length+"\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            for(int i=0;i<payload.length;i+=8192){out.write(payload,i,Math.min(8192,payload.length-i));}out.flush();
        }
        @Override public void close()throws IOException{listener.close();}
    }
    private void collect(AccessibilityNodeInfo n,List<AccessibilityNodeInfo> all){
        if(n==null)return;all.add(n);for(int i=0;i<n.getChildCount();i++)collect(n.getChild(i),all);
    }
    private boolean tapSystemSave(){
        AccessibilityNodeInfo root=inst.getUiAutomation().getRootInActiveWindow();
        if(root==null||!String.valueOf(root.getPackageName()).contains("documentsui"))return false;
        List<AccessibilityNodeInfo> nodes=new ArrayList<>();collect(root,nodes);
        for(AccessibilityNodeInfo n:nodes){
            String id=String.valueOf(n.getViewIdResourceName()),t=String.valueOf(n.getText());
            if(n.isEnabled()&&n.isVisibleToUser()&&(id.endsWith(":id/action_menu_save")||t.equalsIgnoreCase("Save")||t.equalsIgnoreCase("Guardar"))){
                AccessibilityNodeInfo b=n;for(int i=0;i<3&&!b.isClickable()&&b.getParent()!=null;i++)b=b.getParent();
                if(b.performAction(AccessibilityNodeInfo.ACTION_CLICK))return true;
            }
        }
        return false;
    }
    private void inspectCurrent(ActivityScenario<MainActivity> s,String version)throws Exception{
        // The status changes from pending to success after application-level
        // DB + DOM health and notifyAppReady; poll the actual native bridge.
        long end=SystemClock.elapsedRealtime()+60000;
        while(SystemClock.elapsedRealtime()<end){
            eval(s,"window.__otaCurrent=null;Capacitor.nativePromise('CapacitorUpdater','current',{}).then(v=>window.__otaCurrent=v);true");
            SystemClock.sleep(400);
            if("true".equals(eval(s,"Boolean(window.__otaCurrent?.bundle?.version?.includes("+JSONObject.quote(version)+")&&window.__otaCurrent?.bundle?.status==='success')")))return;
        }
        fail("Capgo current never acknowledged healthy signed bundle");
    }
    private void status(ActivityScenario<MainActivity> s)throws Exception{
        eval(s,"window.__otaStatus=null;Capacitor.nativePromise('PhotoLayraOta','status',{}).then(v=>window.__otaStatus=v);true");
        waitFor(s,"!!window.__otaStatus&&window.__otaStatus.enabled===true");
    }
    private String fixtureVersion(byte[] envelope)throws Exception{
        JSONObject data=new JSONObject(new String(envelope,StandardCharsets.UTF_8));
        byte[] payload=Base64.decode(data.getString("payload"),Base64.URL_SAFE|Base64.NO_WRAP|Base64.NO_PADDING);
        return new JSONObject(new String(payload,StandardCharsets.UTF_8)).getString("version");
    }
    private void waitDocumentsUi()throws Exception{
        long end=SystemClock.elapsedRealtime()+60000;
        while(SystemClock.elapsedRealtime()<end){
            AccessibilityNodeInfo root=inst.getUiAutomation().getRootInActiveWindow();
            if(root!=null&&String.valueOf(root.getPackageName()).contains("documentsui"))return;
            SystemClock.sleep(250);
        }
        fail("Actual SAF document creator did not appear");
    }
    private void importMedia(ActivityScenario<MainActivity> s)throws Exception{
        waitFor(s,"!!document.querySelector('.rv-mobile-nav a[href*=trim]')");
        tap(s,".rv-mobile-nav a[href*=trim]");
        waitFor(s,"location.hash.includes('/trim')&&!!document.querySelector('input[type=file]')");
        String encoded;
        try(InputStream in=inst.getContext().getAssets().open("paisaje-demo.mp4")){
            encoded=Base64.encodeToString(readAll(in),Base64.NO_WRAP);
        }
        assertEquals("true",eval(s,"(()=>{const b=Uint8Array.from(atob('"+encoded+"'),c=>c.charCodeAt(0));const d=new DataTransfer();d.items.add(new File([b],'paisaje-demo.mp4',{type:'video/mp4'}));const input=document.querySelector('input[type=file]');input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true})()"));
        waitFor(s,"!!document.querySelector('video')&&!!document.querySelector('[data-export-run]:not([disabled])')");
    }
    private void assertBlocked(ActivityScenario<MainActivity> s)throws Exception{
        waitFor(s,"!!document.querySelector('[data-ota-activate][disabled]')");
        assertEquals("true",eval(s,"(()=>{document.querySelector('[data-ota-activate]').click();return !document.querySelector('meta[name=ritvena-ota-fixture]')})()"));
    }
    @Test public void signedUpdateAfterRealExportCancellationAndSaveAndRollback()throws Exception{
        assertTrue("Fixture only",BuildConfig.PHOTOLAYRA_OTA_FIXTURE);
        assertEquals(PackageManager.PERMISSION_GRANTED,inst.getTargetContext().checkSelfPermission(Manifest.permission.INTERNET));
        try(FixtureServer server=new FixtureServer();ActivityScenario<MainActivity> s=ActivityScenario.launch(MainActivity.class)){
            waitFor(s,"location.origin==='https://localhost'&&!!document.querySelector('rv-root h1')&&!!document.querySelector('[data-ota-check]')");
            connectFixture(s,server);
            readyForInput(s);
            // Fresh install starts in system mode. Verify each actual tap after
            // the native startup gate and on a committed compositor frame.
            waitFor(s,"document.documentElement.dataset.atrTheme==='system'&&!!document.querySelector('button[aria-label=\"Cambiar tema: Sistema\"]')");
            tap(s,"button[aria-label='Cambiar tema: Sistema']");
            waitFor(s,"document.documentElement.dataset.atrTheme==='light'&&localStorage.getItem('ritvena-theme-mode')==='light'&&!!document.querySelector('button[aria-label=\"Cambiar tema: Claro\"]')");
            tap(s,"button[aria-label='Cambiar tema: Claro']");
            waitFor(s,"document.documentElement.dataset.atrTheme==='dark'&&localStorage.getItem('ritvena-theme-mode')==='dark'&&!!document.querySelector('button[aria-label=\"Cambiar tema: Oscuro\"]')");
            tap(s,"[data-ota-check]");waitFor(s,"!!document.querySelector('[data-ota-download]:not([disabled])')");
            tap(s,"[data-ota-download]");waitFor(s,"!!document.querySelector('[data-ota-activate]:not([disabled])')");
            status(s);assertEquals("true",eval(s,"window.__otaStatus.revision===1&&window.__otaStatus.pending&&!window.__otaStatus.activationRequested"));
            // Prepared update may coexist with editing; it must not activate automatically.
            importMedia(s);assertBlocked(s);
            tap(s,"[data-export-run]");
            waitDocumentsUi();
            inst.getUiAutomation().executeShellCommand("input keyevent 4").close();
            waitFor(s,"document.body.innerText.includes('Guardado cancelado.')&&!!document.querySelector('[data-export-save]')");
            assertBlocked(s);
            tap(s,"[data-export-save]");waitDocumentsUi();
            long end=SystemClock.elapsedRealtime()+30000;boolean clicked=false;
            while(SystemClock.elapsedRealtime()<end){if(tapSystemSave()){clicked=true;break;}SystemClock.sleep(300);}
            assertTrue("Actual SAF save tapped",clicked);
            waitFor(s,"document.body.innerText.includes('Archivo guardado.')");assertBlocked(s);
            AtomicReference<Uri> chosen=new AtomicReference<>();s.onActivity(a->chosen.set(OtaQaExportProbe.take(a)));
            assertNotNull("Actual output URI",chosen.get());
            byte[] saved;try(InputStream in=inst.getTargetContext().getContentResolver().openInputStream(chosen.get())){assertNotNull(in);saved=readAll(in);}
            assertTrue("Exported media bytes",saved.length>24);
            assertEquals("ftyp",new String(saved,4,4,StandardCharsets.US_ASCII));
            tap(s,"[data-ota-end]");waitFor(s,"!!document.querySelector('[data-ota-confirm-end]')");
            tap(s,"[data-ota-confirm-end]");waitFor(s,"!!document.querySelector('[data-ota-activate]:not([disabled])')");
            tap(s,"[data-ota-activate]");
            waitFor(s,"document.querySelector('meta[name=ritvena-ota-fixture]')?.content==='good'&&location.origin==='https://localhost'&&!!document.querySelector('[data-ota-check]')");
            inspectCurrent(s,fixtureVersion(server.goodManifest));
            readyForInput(s);
            assertEquals("true",eval(s,"document.documentElement.dataset.atrTheme==='dark'&&localStorage.getItem('ritvena-theme-mode')==='dark'&&!document.querySelector('video')&&!navigator.serviceWorker?.controller"));
            connectFixture(s,server);server.mode=FixtureServer.Mode.BAD;
            tap(s,"[data-ota-check]");waitFor(s,"!!document.querySelector('[data-ota-download]:not([disabled])')");tap(s,"[data-ota-download]");
            waitFor(s,"!!document.querySelector('[data-ota-activate]:not([disabled])')");tap(s,"[data-ota-activate]");
            waitFor(s,"document.querySelector('meta[name=ritvena-ota-fixture]')?.content==='bad'");
            waitFor(s,"document.querySelector('meta[name=ritvena-ota-fixture]')?.content==='good'&&!!document.querySelector('[data-ota-check]')");
            inspectCurrent(s,fixtureVersion(server.goodManifest));
            readyForInput(s);
            assertEquals("true",eval(s,"document.documentElement.dataset.atrTheme==='dark'"));
            status(s);assertEquals("true",eval(s,"window.__otaStatus.revision===2&&!window.__otaStatus.pending"));
            connectFixture(s,server);server.mode=FixtureServer.Mode.GOOD;
            tap(s,"[data-ota-check]");waitFor(s,"document.body.innerText.includes('No hay una actualización firmada compatible disponible.')&&!document.querySelector('[data-ota-download]')");
            System.out.println("Ritvena OTA fixture: real import/render/SAF cancel+save, restart gate, signed activation, rollback, theme, replay.");
        }
    }
}
