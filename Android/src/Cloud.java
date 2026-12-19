package io.github.p1r2y.quinternion;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class Cloud {
    static final class Failure extends Exception {
        Failure(String message) { super(message); }
    }
    // Existing connection settings are encrypted under this Android Keystore alias.
    private static final String ALIAS = "quinternion.endpoint.v1";
    private final Set<HttpsURLConnection> active = ConcurrentHashMap.newKeySet();
    private volatile boolean closed;

    private synchronized SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) throw new Failure("请重新输入连接码");
        KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return gen.generateKey();
    }

    String seal(JSONObject input) throws Exception {
        String address = input.getString("url").trim(), token = input.getString("token");
        if (!token.matches("[a-zA-Z0-9_-]{32,256}")) throw new Failure("连接码格式无效");
        URI uri;
        try { uri = new URI(address); }
        catch (URISyntaxException e) { throw new Failure("请输入完整的服务器地址"); }
        if (address.length() > 1024 || !"https".equalsIgnoreCase(uri.getScheme()) ||
            uri.getHost() == null || uri.getRawUserInfo() != null ||
            uri.getRawQuery() != null || uri.getRawFragment() != null)
            throw new Failure("请使用 HTTPS 地址");
        JSONObject pair = new JSONObject().put("url",address.replaceFirst("/+$","")).put("token", token);
        return encrypt(pair);
    }

    String encrypt(JSONObject pair) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] ciphertext = cipher.doFinal(pair.toString().getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP) + "." +
            Base64.encodeToString(ciphertext,Base64.NO_WRAP);
    }

    JSONObject open(String auth) throws Failure {
        try {
            String[] parts = auth.split("\\.",2);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,Base64.decode(parts[0],0)));
            return new JSONObject(new String(cipher.doFinal(Base64.decode(parts[1],0)),StandardCharsets.UTF_8));
        } catch (Exception e) { throw new Failure("请重新输入连接码"); }
    }

    String request(JSONObject input) throws Exception {
        String action = input.getString("action");
        if (!action.matches("info|init|sync|watch|presence|images")) throw new Failure("请求无效");
        JSONObject account = open(input.getString("auth"));
        URL url = new URL(account.getString("url") + "/v1/" + action);
        HttpsURLConnection conn = (HttpsURLConnection) url.openConnection();
        active.add(conn);
        try {
            if (closed) throw new Failure("连接已关闭");
            conn.setConnectTimeout(7000);
            conn.setReadTimeout(action.equals("presence") ? 6000 : action.equals("watch") ? 30000 : 90000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Authorization","Bearer " + account.getString("token"));
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("Accept-Encoding","gzip");
            conn.setDoOutput(true);
            byte[] bytes = input.getString("body").getBytes(StandardCharsets.UTF_8);
            if (input.optBoolean("compress") && bytes.length >= 4096) {
                ByteArrayOutputStream zip = new ByteArrayOutputStream();
                try (GZIPOutputStream out = new GZIPOutputStream(zip)) { out.write(bytes); }
                bytes = zip.toByteArray();
                conn.setRequestProperty("Content-Encoding","gzip");
            }
            conn.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream stream = conn.getOutputStream()) { stream.write(bytes); }
            int status = conn.getResponseCode();
            switch (status) {
                case 401: case 403: throw new Failure("连接码无效");
                case 404: throw new Failure("请检查服务地址");
                case 409: throw new Failure("云端作品已更换，请重新连接");
                case 423: throw new Failure("设备已暂停");
                case 413: throw new Failure("作品超出服务容量");
                case 400: case 422: throw new Failure("服务器拒绝了无效数据");
                case 429: throw new Failure("请求过于频繁");
                default: if (status != 200) throw new Failure("同步服务暂不可用");
            }
            try (InputStream stream = conn.getInputStream();
                 Reader reader = new InputStreamReader("gzip".equalsIgnoreCase(conn.getContentEncoding())
                    ? new GZIPInputStream(stream) : stream, StandardCharsets.UTF_8)) {
                StringBuilder result = new StringBuilder();
                char[] buffer = new char[8192];
                int count;
                long limit = Math.min(96L * 1024 * 1024, Runtime.getRuntime().maxMemory() / 8);
                while ((count = reader.read(buffer)) >= 0) {
                    if (result.length() + count > limit) throw new Failure("作品超出手机内存限制");
                    result.append(buffer,0,count);
                }
                return result.toString();
            }
        } catch (SocketTimeoutException e) { throw new Failure("连接超时"); }
        catch (IOException e) { throw new Failure("无法连接服务器"); }
        finally { active.remove(conn); conn.disconnect(); }
    }
    void close() {
        closed = true;
        for (HttpsURLConnection conn : active) conn.disconnect();
    }
}
