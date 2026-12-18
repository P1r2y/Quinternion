package io.github.p1r2y.quinternion;

import android.os.SystemClock;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.JSONObject;

// One short-lived TCP exchange per RPC. The shared client authenticates each
// connection before requesting a large frame. This bridge never gets room keys.
final class Lan {
    private static final int MAX=24*1024*1024;
    private static final String BAD="局域网地址无效", FAILED="局域网连接中断";
    private final boolean testing;
    private ServerSocket listener;
    private long next, epoch;
    private final Map<String,Peer> peers=new HashMap<>();
    private static final class Peer {
        final Socket socket;
        final long opened=SystemClock.elapsedRealtime();
        Peer(Socket socket){this.socket=socket;}
    }
    Lan(boolean testing){this.testing=testing;}

    private boolean allowed(InetAddress ip){
        return ip instanceof Inet4Address &&
            (ip.isSiteLocalAddress() || (testing && "127.0.0.1".equals(ip.getHostAddress())));
    }
    private InetAddress literal(String value) throws Exception {
        if(!value.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))throw new Cloud.Failure(BAD);
        byte[] bytes=new byte[4];
        String[] fields=value.split("\\.");
        for(int i=0;i<4;i++){
            int b=Integer.parseInt(fields[i]);
            if(b>255||!Integer.toString(b).equals(fields[i]))throw new Cloud.Failure(BAD);
            bytes[i]=(byte)b;
        }
        InetAddress ip=InetAddress.getByAddress(bytes);
        if(!allowed(ip))throw new Cloud.Failure(BAD);
        return ip;
    }
    private String addresses() throws IOException {
        LinkedHashSet<String> hosts=new LinkedHashSet<>();
        if(testing)hosts.add("127.0.0.1");
        Enumeration<NetworkInterface> all=NetworkInterface.getNetworkInterfaces();
        if(all!=null)for(NetworkInterface nic:Collections.list(all)){
            if(!nic.isUp()||nic.isLoopback())continue;
            for(InetAddress address:Collections.list(nic.getInetAddresses())){
                if(allowed(address))hosts.add(address.getHostAddress());
            }
        }
        return String.join(",",hosts);
    }
    private static void close(Closeable c){
        if(c!=null)try{c.close();}catch(IOException ignored){}
    }
    synchronized void stop(){
        epoch++;
        close(listener);
        listener=null;
        for(Peer p:peers.values())close(p.socket);
        peers.clear();
    }
    private String open(boolean accept,String address) throws Exception {
        ServerSocket server;
        long generation;
        synchronized(this){server=listener;generation=epoch;}
        Socket s=null;
        try{
            if(accept){
                if(server==null)throw new IOException();
                s=server.accept();
                if(!allowed(s.getInetAddress()))throw new Cloud.Failure(BAD);
            }else{
                if(!address.matches("[0-9.]{7,15}:[0-9]{4,5}"))throw new Cloud.Failure(BAD);
                String[] fields=address.split(":");
                InetAddress ip=literal(fields[0]);
                int port=Integer.parseInt(fields[1]);
                if(port<1024||port>65535)throw new Cloud.Failure(BAD);
                s=new Socket();
                s.connect(new InetSocketAddress(ip,port),5000);
            }
            s.setTcpNoDelay(true);
            synchronized(this){
                if(epoch!=generation)throw new IOException();
                Iterator<Peer> iterator=peers.values().iterator();
                while(iterator.hasNext()){
                    Peer p=iterator.next();
                    if(SystemClock.elapsedRealtime()-p.opened>45000){close(p.socket);iterator.remove();}
                }
                if(peers.size()>=24)throw new Cloud.Failure("请求繁忙");
                String key=Long.toString(++next);
                peers.put(key,new Peer(s));
                s=null;
                return key;
            }
        }finally{close(s);}
    }
    private String transfer(Socket s, String data, int limit) throws Exception {
        if(data.length()>MAX||limit<0||limit>MAX)throw new Cloud.Failure(BAD);
        s.setSoTimeout(limit<=1024?5000:18000);
        if(!data.isEmpty()){
            byte[] bytes=data.getBytes(StandardCharsets.US_ASCII);
            DataOutputStream out=new DataOutputStream(s.getOutputStream());
            out.writeInt(bytes.length);
            out.write(bytes);
            out.flush();
        }
        if(limit==0)return "";
        DataInputStream in=new DataInputStream(s.getInputStream());
        int size=in.readInt();
        if(size<=0||size>limit)throw new IOException();
        byte[] bytes=new byte[size];
        long deadline=SystemClock.elapsedRealtime()+20000;
        for(int offset=0;offset<size;offset+=16384){
            if(SystemClock.elapsedRealtime()>deadline)throw new IOException();
            in.readFully(bytes,offset,Math.min(16384,size-offset));
        }
        return new String(bytes,StandardCharsets.US_ASCII);
    }
    String run(JSONObject args) throws Cloud.Failure {
        try{
            String op=args.getString("op"),address=args.optString("address"),slot=args.optString("slot");
            switch(op){
                case "addresses":return addresses();
                case "listen":
                    synchronized(this){
                        if(listener!=null)throw new Cloud.Failure("请求繁忙");
                        listener=new ServerSocket(0,16,literal(address));
                        return address+":"+listener.getLocalPort();
                    }
                case "accept":return open(true,address);
                case "connect":return open(false,address);
                case "io":
                    Peer p;
                    synchronized(this){p=peers.get(slot);}
                    if(p==null)throw new IOException();
                    return transfer(p.socket,args.getString("data"),args.getInt("limit"));
                case "drop":
                    synchronized(this){
                        Peer previous=peers.remove(slot);
                        if(previous!=null)close(previous.socket);
                    }
                    return "";
                case "stop":stop();return "";
                default:throw new Cloud.Failure(BAD);
            }
        }catch(Cloud.Failure e){throw e;}
        catch(Exception e){throw new Cloud.Failure(FAILED);}
    }
}
