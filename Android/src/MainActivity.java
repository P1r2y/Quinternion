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
    private static final int PICK = 1, SAVE = 2, SETTINGS_DIRECTORY = 3, EXPORT_FILE = 4;
    private File exporting;
    private int exportId;
    private static final String POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; "
        + "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; frame-src 'none'; "
        + "object-src 'none'; base-uri 'none'; form-action 'none'";
    private final ThreadPoolExecutor io = new ThreadPoolExecutor(4, 4, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(16));
    private final ConcurrentHashMap<Integer,String> replies = new ConcurrentHashMap<>();
    private final Cloud cloud = new Cloud();
    private final Agent agent = new Agent();
    private final AgentSettings agentSettings = new AgentSettings(this, cloud);
    private final ThreadPoolExecutor settingsIO = new ThreadPoolExecutor(0, 1, 15, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(4));
    private volatile JSONObject directoryRequest;
    private int directoryRequestId;
    private final ThreadPoolExecutor assistantPool = new ThreadPoolExecutor(0, 6, 15, TimeUnit.SECONDS,
        new SynchronousQueue<>());
    private Lan lan;
    private final ThreadPoolExecutor links = new ThreadPoolExecutor(6, 6, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(32));
    private final Updates updates = new Updates(this);
    private WebView web;
    private FrameLayout root;
    private ValueCallback<Uri[]> picker;
    private String output;
    private boolean outputBinary;
    private int outputId;
    private volatile boolean closed;

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        settingsIO.execute(agentSettings::prepare);
        lan=new Lan((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)!=0);
        links.allowCoreThreadTimeOut(true);
        root = new FrameLayout(this);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0));
        getWindow().setFormat(android.graphics.PixelFormat.TRANSLUCENT);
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
        // Set the compositor background once, before the first navigation.
        // The page owns opaque colors; switching WebView from an opaque color
        // to transparent after navigation leaves the old color on some builds.
        web.setBackgroundColor(android.graphics.Color.TRANSPARENT);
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
                boolean multiple=params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE;
                boolean image = false, html = false;
                for (String accept : params.getAcceptTypes()) {
                    if (accept.startsWith("image/")) image = true;
                    if (accept.contains("text/html") || accept.contains(".htm")) html = true;
                }
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(!multiple && image && !html ? "image/*" : "*/*");
                if (multiple) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
                if (!multiple && image && html) intent.putExtra(Intent.EXTRA_MIME_TYPES,
                    new String[]{"image/*", "text/html", "application/xhtml+xml", "application/octet-stream"});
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

    private void agentChunk(String ticket, String data) {
        String encoded=android.util.Base64.encodeToString(data.getBytes(StandardCharsets.UTF_8),android.util.Base64.NO_WRAP);
        runOnUiThread(()->{
            if (!closed) web.evaluateJavascript("window.agentChunk&&window.agentChunk('"+ticket+"','"+encoded+"')",null);
        });
    }

    private void theme(boolean dark) {
        int color = dark ? 0xff1f1f1e : 0xfffefdfb;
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
    private void settings(int id, String json, JSONObject selected, Uri tree, int flags) {
        try {
            settingsIO.execute(() -> {
                if (closed) return;
                try {
                    JSONObject args = selected == null ? new JSONObject(json) : selected;
                    String action = args.optString("action");
                    if (selected == null && !action.startsWith("data_") && directoryRequest != null)
                        throw new Cloud.Failure("agent.busy");
                    if (selected == null && "pick".equals(action)) {
                        agentSettings.checkPickerInput(args);
                        directoryRequestId = id;
                        directoryRequest = args;
                        runOnUiThread(() -> {
                            if (closed) return;
                            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
                                AgentSettings.FLAGS | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                            try { startActivityForResult(intent, SETTINGS_DIRECTORY); }
                            catch (RuntimeException e) {
                                directoryRequest = null;
                                reply(id, "agent.storage", false);
                            }
                        });
                        return;
                    }
                    reply(id, agentSettings.run(args, tree, flags), true);
                } catch (Cloud.Failure e) { reply(id, e.getMessage(), false); }
                catch (Exception e) { reply(id, "agent.storage", false); }
                finally { if (selected != null) directoryRequest = null; }
            });
        } catch (RejectedExecutionException e) {
            if (selected != null) directoryRequest = null;
            reply(id, "agent.busy", false);
        }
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
        @JavascriptInterface public void surface(boolean dark, boolean transparent, String background) {
            if(background==null||!background.matches("#[a-fA-F0-9]{6}"))return;
            runOnUiThread(()->{
                if(closed)return;
                MainActivity.this.theme(dark);
                int flag=android.view.WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER;
                if(transparent)getWindow().addFlags(flag);else getWindow().clearFlags(flag);
                int color=android.graphics.Color.parseColor(background);
                getWindow().setStatusBarColor(color);
                getWindow().setNavigationBarColor(color);
                root.invalidate();
            });
        }
        @JavascriptInterface public void invoke(int id, String command, String json) {
            if (closed) return;
            if ("agent_copy".equals(command)) {
                runOnUiThread(()->{
                    try{
                        String text=new JSONObject(json).getString("text");
                        if(closed||text.length()>48000||!hasWindowFocus())throw new IllegalStateException();
                        android.content.ClipboardManager clipboard=(android.content.ClipboardManager)getSystemService(CLIPBOARD_SERVICE);
                        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Quinternion",text));
                        reply(id,"ok",true);
                    }catch(Exception e){reply(id,"复制失败",false);}
                });
                return;
            }
            if ("agent_files".equals(command)) {
                run(id,()->{
                    try{
                        JSONObject q=new JSONObject(json).getJSONObject("request");
                        if("export".equals(q.optString("action"))){
                            File original=AgentFiles.existing(MainActivity.this,q);
                            runOnUiThread(()->exportSession(id,original,q.optString("name")));
                        }else reply(id,AgentFiles.invoke(MainActivity.this,agentSettings,q),true);
                    }catch(Cloud.Failure e){reply(id,e.getMessage(),false);}
                    catch(Exception e){reply(id,"agent.file",false);}
                });
                return;
            }
            if ("agent_settings".equals(command)) {
                settings(id, json, null, null, 0);
                return;
            }
            if ("agent_cancel".equals(command)) {
                try { agent.cancel(new JSONObject(json).getString("ticket")); reply(id,"",true); }
                catch (Exception e) { reply(id,"agent.cancelled",false); }
                return;
            }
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
            if ("agent_request".equals(command)) {
                try {
                    assistantPool.execute(()->{
                        try { reply(id,agent.request(cloud,new JSONObject(json).getJSONObject("input"),MainActivity.this::agentChunk),true); }
                        catch (Cloud.Failure e) { reply(id,e.getMessage(),false); }
                        catch (Exception e) { reply(id,"agent.network",false); }
                    });
                } catch(RejectedExecutionException e){reply(id,"agent.busy",false);}
                return;
            }
            run(id, () -> {
                try {
                    JSONObject args = new JSONObject(json);
                    if ("agent_link".equals(command)) {
                        String link=args.getString("url");
                        Uri dest=Uri.parse(link);
                        if(!"https".equals(dest.getScheme()) || dest.getHost()==null || dest.getUserInfo()!=null || link.length()>2048)
                            throw new Cloud.Failure("agent.address");
                        runOnUiThread(()->{try{startActivity(new Intent(Intent.ACTION_VIEW,dest));reply(id,"ok",true);}
                            catch (RuntimeException e){reply(id,"agent.address",false);}});
                    } else if ("agent_seal".equals(command)) reply(id,agent.seal(cloud,args),true);
                    else if ("image_cache".equals(command)) reply(id, ImageCache.run(MainActivity.this, args), true);
                    else if ("backup_copy".equals(command)) reply(id, BackupCopy.run(MainActivity.this, args), true);
                    else if ("update_check".equals(command)) reply(id, updates.check(), true);
                    else if ("update_download".equals(command)) {updates.download();reply(id,"ok",true);}
                    else if ("update_install".equals(command)) {updates.install();reply(id,"ok",true);}
                    else if ("save".equals(command)) {
                        String content = args.getString("content"), filename = args.getString("filename");
                        boolean binary="qbook".equals(args.optString("type"));
                        runOnUiThread(() -> saveAs(id, filename, content, binary));
                    } else if ("cloud_seal".equals(command)) reply(id, cloud.seal(args), true);
                    else if ("cloud_request".equals(command)) reply(id, cloud.request(args), true);
                    else reply(id, "不支持的操作", false);
                } catch (Cloud.Failure e) { reply(id, e.getMessage(), false); }
                catch (Exception e) { reply(id, "操作失败", false); }
            });
        }
    }
    private void exportSession(int id,File file,String name){
        if(closed)return;
        if(exporting!=null||output!=null){reply(id,"agent.busy",false);return;}
        exporting=file;exportId=id;
        try {
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,name);
            startActivityForResult(i,EXPORT_FILE);
        }catch(RuntimeException e){exporting=null;reply(id,"agent.file",false);}
    }
    private void saveAs(int id, String filename, String content, boolean binary) {
        if (closed) return;
        if (output != null) { reply(id, "正在导出", false); return; }
        output = content;
        outputBinary=binary;
        outputId = id;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(binary ? "application/octet-stream" : filename.endsWith(".json") ? "application/json" :
                filename.endsWith(".md") ? "text/markdown" : "text/plain")
            .putExtra(Intent.EXTRA_TITLE, filename);
        try { startActivityForResult(intent, SAVE); }
        catch (RuntimeException e) { output = null; reply(id, "无法打开文件选择器", false); }
    }
    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        boolean valid = uri != null && "content".equals(uri.getScheme());
        if (request == SETTINGS_DIRECTORY && directoryRequest != null) {
            if (result == RESULT_OK && !valid) {
                directoryRequest = null;
                reply(directoryRequestId, "agent.storage", false);
            } else settings(directoryRequestId, null, directoryRequest, uri, valid ? intent.getFlags() : 0);
            return;
        }
        if (request == PICK && picker != null) {
            java.util.ArrayList<Uri> picked=new java.util.ArrayList<>();
            if(result==RESULT_OK&&intent!=null&&intent.getClipData()!=null){
                android.content.ClipData clip=intent.getClipData();
                for(int i=0;i<Math.min(7,clip.getItemCount());i++){
                    Uri u=clip.getItemAt(i).getUri();
                    if(u!=null&&"content".equals(u.getScheme()))picked.add(u);
                }
            }else if(valid)picked.add(uri);
            picker.onReceiveValue(picked.isEmpty()?null:picked.toArray(new Uri[0]));
            picker = null;
        }
        if(request==EXPORT_FILE&&exporting!=null){
            int id=exportId;File file=exporting;exporting=null;
            if(!valid){reply(id,"false",true);return;}
            run(id,()->{
                try(InputStream in=new FileInputStream(file); OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                    byte[] block=new byte[65536];int n;
                    while((n=in.read(block))!=-1)out.write(block,0,n);
                }catch(Exception e){reply(id,"agent.file",false);return;}
                reply(id,"true",true);
            });
            return;
        }
        if (request == SAVE && output != null) {
            String text = output;
            boolean binary=outputBinary;
            int id = outputId;
            output = null;
            if (!valid) { reply(id, "false", true); return; }
            run(id, () -> {
                try (OutputStream stream=getContentResolver().openOutputStream(uri,"wt")) {
                    if(stream==null)throw new IOException();
                    if(binary){
                        for(int i=0;i<text.length();i+=65536)
                            stream.write(android.util.Base64.decode(text.substring(i,Math.min(i+65536,text.length())),android.util.Base64.NO_WRAP));
                    }else{
                        Writer writer=new OutputStreamWriter(stream,StandardCharsets.UTF_8);
                        writer.write(text);writer.flush();
                    }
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
        directoryRequest = null;
        settingsIO.shutdownNow();
        io.shutdownNow();
        links.shutdownNow();
        lan.stop();
        agent.close();
        assistantPool.shutdownNow();
        cloud.close();
        replies.clear();
        web.removeJavascriptInterface(BRIDGE);
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
