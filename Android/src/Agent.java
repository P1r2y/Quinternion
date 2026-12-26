package io.github.p1r2y.quinternion;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.GZIPInputStream;
import org.json.JSONObject;

final class Agent {
    interface Chunks { void receive(String ticket, String data); }
    private final ConcurrentHashMap<String,HttpURLConnection> pending = new ConcurrentHashMap<>();
    private volatile boolean closed;

    private static URL endpoint(String value) throws Cloud.Failure {
        try {
            URI uri = new URI(value);
            boolean loopback="127.0.0.1".equals(uri.getHost()) || "localhost".equals(uri.getHost());
            if (value.length() <= 2048 && ("https".equalsIgnoreCase(uri.getScheme()) ||
                (loopback && "http".equalsIgnoreCase(uri.getScheme()))) &&
                uri.getHost() != null && uri.getRawUserInfo() == null &&
                uri.getRawQuery() == null && uri.getRawFragment() == null) return uri.toURL();
        } catch (Exception ignored) {}
        throw new Cloud.Failure("agent.address");
    }
    String seal(Cloud cloud, JSONObject input) throws Exception {
        String url=input.getString("url"), kind=input.getString("kind"), token=input.getString("token");
        endpoint(url);
        if (!kind.matches("chat|responses|search") || !token.matches("[!-~]{0,4096}"))
            throw new Cloud.Failure("agent.config");
        return cloud.encrypt(new JSONObject().put("agent_url",url).put("agent_key",token).put("kind",kind));
    }
    void cancel(String ticket) {
        HttpURLConnection request=pending.remove(ticket);
        if (request != null) request.disconnect();
    }
    void close() {
        closed=true;
        for (String ticket:pending.keySet()) cancel(ticket);
    }
    String request(Cloud cloud, JSONObject input, Chunks chunks) throws Exception {
        String ticket=input.getString("ticket"), url=input.getString("url"), kind=input.getString("kind");
        if (!kind.matches("chat|responses|search")) throw new Cloud.Failure("agent.config");
        if (!ticket.matches("[a-zA-Z0-9_-]{1,64}")) throw new Cloud.Failure("agent.config");
        String meta=input.optString("meta");
        String target=url;
        if(!meta.isEmpty()){
            if(kind.equals("search") || (!meta.equals("models")&&!meta.equals("magpie/quotas")) ||
               !url.matches(".+/(chat/completions|responses)$")) throw new Cloud.Failure("agent.config");
            target=url.replaceFirst("/(chat/completions|responses)$","/")+meta;
        }
        HttpURLConnection c=(HttpURLConnection)endpoint(target).openConnection();
        if (pending.size()>=8 || pending.putIfAbsent(ticket,c)!=null) throw new Cloud.Failure("agent.busy");
        long start=android.os.SystemClock.elapsedRealtime(), tick=start;
        try {
            if (closed) throw new Cloud.Failure("agent.cancelled");
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(8000);
            boolean generation=meta.isEmpty() && !"search".equals(kind);
            c.setReadTimeout(generation ? 300000 : 90000);
            c.setRequestProperty("Accept-Encoding","gzip");
            JSONObject cfg=cloud.open(input.getString("auth"));
            if (!url.equals(cfg.optString("agent_url"))||!kind.equals(cfg.optString("kind")))
                throw new Cloud.Failure("agent.config");
            String key=cfg.getString("agent_key");
            if (!key.isEmpty()) c.setRequestProperty("Authorization","Bearer "+key);
            if (meta.isEmpty()) {
                c.setRequestMethod("POST");
                c.setRequestProperty("Content-Type","application/json");
                byte[] bytes=input.getString("body").getBytes(StandardCharsets.UTF_8);
                if (bytes.length>("search".equals(kind)?524288:12*1024*1024)) throw new Cloud.Failure("agent.limit");
                c.setFixedLengthStreamingMode(bytes.length);
                c.setDoOutput(true);
                try (OutputStream out=c.getOutputStream()) {out.write(bytes);}
            }
            int status=c.getResponseCode();
            if (status<200||status>=300) throw new Cloud.Failure("agent.http."+status);
            int cursor=0, limit=(generation ? 8 : 2)*1024*1024;
            try (InputStream stream=c.getInputStream();
                 Reader reader=new InputStreamReader("gzip".equalsIgnoreCase(c.getContentEncoding())
                    ?new GZIPInputStream(stream):stream,StandardCharsets.UTF_8)) {
                StringBuilder result=new StringBuilder();
                char[] buffer=new char[8192];
                int n;
                while ((n=reader.read(buffer))>=0) {
                    long now=android.os.SystemClock.elapsedRealtime();
                    if (closed||pending.get(ticket)!=c) throw new Cloud.Failure("agent.cancelled");
                    if (now-start>(generation ? 900000 : 120000)) throw new Cloud.Failure("agent.timeout");
                    if (result.length()+n>limit) throw new Cloud.Failure("agent.limit");
                    result.append(buffer,0,n);
                    if (generation && now-tick>=45 && n>0 &&
                        !Character.isHighSurrogate(buffer[n-1])) {
                        chunks.receive(ticket,result.substring(cursor));
                        cursor=result.length();
                        tick=now;
                    }
                }
                return result.toString();
            }
        } catch (SocketTimeoutException e) {throw new Cloud.Failure("agent.timeout");}
        catch (IOException e) {throw new Cloud.Failure("agent.network");}
        finally {pending.remove(ticket,c);c.disconnect();}
    }
}
