package io.github.p1r2y.quinternion;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.text.InputType;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String BRIDGE = "QuinternionAndroid";
    private static final int PICK = 1, SAVE = 2;
    private static final String POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; "
        + "img-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; "
        + "object-src 'none'; base-uri 'none'; form-action 'none'";
    private final ThreadPoolExecutor io = new ThreadPoolExecutor(4, 4, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(16));
    private final ConcurrentHashMap<Integer,String> replies = new ConcurrentHashMap<>();
    private final Cloud cloud = new Cloud();
    private Lan lan;
    private final ThreadPoolExecutor links = new ThreadPoolExecutor(6, 6, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(32));
    private final Updates updates = new Updates(this);
    private WebView web;
    private FrameLayout root;
    private ValueCallback<Uri[]> picker;
    private String output;
    private int outputId;
    private volatile boolean closed;

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        lan=new Lan((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)!=0);
        links.allowCoreThreadTimeOut(true);
        root = new FrameLayout(this);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this) {
            @Override public InputConnection onCreateInputConnection(EditorInfo info) {
                InputConnection connection = super.onCreateInputConnection(info);
                if ((info.inputType & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_TEXT) {
                    info.inputType &= ~(InputType.TYPE_TEXT_FLAG_AUTO_CORRECT | InputType.TYPE_TEXT_FLAG_AUTO_COMPLETE);
                    info.inputType |= InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS;
                }
                return connection;
            }
        };
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        root.addView(web);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets pad = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        theme(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                // A language change reloads the packaged shell, never a remote document.
                return !(request.isForMainFrame() && "GET".equals(request.getMethod())
                    && ("https://" + HOST + "/index.html").equals(request.getUrl().toString()));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority()) &&
                    "GET".equals(request.getMethod()) && path != null &&
                    path.matches("/[a-zA-Z0-9_./-]+") && !path.contains("..")) {
                    try {
                        InputStream stream = getAssets().open("app" + path);
                        return new WebResourceResponse(mime(path), "UTF-8", 200, "OK",
                            Collections.singletonMap("Content-Security-Policy", POLICY), stream);
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                boolean image = false;
                for (String accept : params.getAcceptTypes()) if (accept.startsWith("image/")) image = true;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(image ? "image/*" : "*/*");
                try { startActivityForResult(intent, PICK); }
                catch (RuntimeException e) { picker = null; callback.onReceiveValue(null); }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), BRIDGE);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private static String mime(String path) {
        String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": return "text/html";
            case "css": return "text/css";
            case "js": return "application/javascript";
            case "woff2": return "font/woff2";
            case "png": return "image/png";
            case "svg": return "image/svg+xml";
            default: return "application/octet-stream";
        }
    }

    private void theme(boolean dark) {
        int color = dark ? 0xff1f1f1e : 0xfffefdfb;
        root.setBackgroundColor(color);
        web.setBackgroundColor(color);
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 :
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    // Pull large results in chunks. Never interpolate manuscript text into JavaScript.
    private void reply(int id, String data, boolean ok) {
        if (closed) return;
        replies.put(id, data);
        runOnUiThread(() -> {
            if (!closed) web.evaluateJavascript("window.phoneReply(" + id + "," + ok + "," +
                data.length() + ")", null);
        });
    }
    private void run(int id, Runnable job) {
        try { io.execute(job); }
        catch (RejectedExecutionException e) { reply(id, "请求繁忙", false); }
    }
    private final class Bridge {
        @JavascriptInterface public String read(int id, int offset) {
            String data = replies.get(id);
            if (data == null || offset < 0 || offset > data.length()) return "";
            int end = Math.min(data.length(), offset + 131072);
            if (end == data.length()) replies.remove(id);
            else if (Character.isHighSurrogate(data.charAt(end - 1))) end--;
            return data.substring(offset, end);
        }
        @JavascriptInterface public void theme(boolean dark) {
            runOnUiThread(() -> { if (!closed) MainActivity.this.theme(dark); });
        }
        @JavascriptInterface public void invoke(int id, String command, String json) {
            if (closed) return;
            if ("lan".equals(command)){
                try{
                    JSONObject input=new JSONObject(json);
                    if("stop".equals(input.getString("op"))){lan.stop();reply(id,"",true);return;}
                    links.execute(()->{
                        try{reply(id,lan.run(input),true);}
                        catch(Cloud.Failure e){reply(id,e.getMessage(),false);}
                        catch(Exception e){reply(id,"操作失败",false);}
                    });
                }catch(RejectedExecutionException e){reply(id,"请求繁忙",false);}
                catch(Exception e){reply(id,"操作失败",false);}
                return;
            }
            run(id, () -> {
                try {
                    JSONObject args = new JSONObject(json);
                    if ("update_check".equals(command)) reply(id, updates.check(), true);
                    else if ("update_download".equals(command)) {updates.download();reply(id,"ok",true);}
                    else if ("update_install".equals(command)) {updates.install();reply(id,"ok",true);}
                    else if ("save".equals(command)) {
                        String content = args.getString("content"), filename = args.getString("filename");
                        runOnUiThread(() -> saveAs(id, filename, content));
                    } else if ("cloud_seal".equals(command)) reply(id, cloud.seal(args), true);
                    else if ("cloud_request".equals(command)) reply(id, cloud.request(args), true);
                    else reply(id, "不支持的操作", false);
                } catch (Cloud.Failure e) { reply(id, e.getMessage(), false); }
                catch (Exception e) { reply(id, "操作失败", false); }
            });
        }
    }
    private void saveAs(int id, String filename, String content) {
        if (closed) return;
        if (output != null) { reply(id, "正在导出", false); return; }
        output = content;
        outputId = id;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(filename.endsWith(".json") ? "application/json" :
                filename.endsWith(".md") ? "text/markdown" : "text/plain")
            .putExtra(Intent.EXTRA_TITLE, filename);
        try { startActivityForResult(intent, SAVE); }
        catch (RuntimeException e) { output = null; reply(id, "无法打开文件选择器", false); }
    }
    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        boolean valid = uri != null && "content".equals(uri.getScheme());
        if (request == PICK && picker != null) {
            picker.onReceiveValue(valid ? new Uri[]{uri} : null);
            picker = null;
        }
        if (request == SAVE && output != null) {
            String text = output;
            int id = outputId;
            output = null;
            if (!valid) { reply(id, "false", true); return; }
            run(id, () -> {
                try (Writer stream = new OutputStreamWriter(getContentResolver().openOutputStream(uri,"wt"),
                                                             StandardCharsets.UTF_8)) {
                    stream.write(text);
                } catch (Exception e) { reply(id, "导出失败", false); return; }
                reply(id, "true", true);
            });
        }
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.phoneBack && phoneBack()", result -> {
            if (!closed && !"true".equals(result)) moveTaskToBack(true);
        });
    }
    @Override protected void onPause() {
        web.evaluateJavascript("window.phoneFlush && phoneFlush()", null);
        web.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        web.evaluateJavascript("window.phoneResume && phoneResume()", null);
    }
    @Override protected void onDestroy() {
        closed = true;
        if (picker != null) picker.onReceiveValue(null);
        picker = null;
        output = null;
        io.shutdownNow();
        links.shutdownNow();
        lan.stop();
        cloud.close();
        replies.clear();
        web.removeJavascriptInterface(BRIDGE);
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
