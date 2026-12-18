package io.github.p1r2y.quinternion;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.math.BigInteger;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class Updates {
    private static final String CHANNEL="https://raw.githubusercontent.com/P1r2y/Quinternion/main/Android/update.json";
    private static final String MIRROR="https://api.github.com/repos/P1r2y/Quinternion/contents/Android/update.json?ref=main";
    private static final String BASE="https://github.com/P1r2y/Quinternion/releases";
    private static final int MAX=32*1024*1024;
    private final Activity activity;
    private String tag, name, hash;
    private int size;
    private boolean verified;

    Updates(Activity owner){ activity=owner; }

    private static byte[] read(InputStream stream,int max) throws IOException {
        try (InputStream in=stream; ByteArrayOutputStream data=new ByteArrayOutputStream()) {
            byte[] block=new byte[16384];
            for(int n;(n=in.read(block))>=0;){
                if(data.size()+n>max)throw new IOException();
                data.write(block,0,n);
            }
            return data.toByteArray();
        }
    }

    private String asset(String file) throws IOException {
        return new String(read(activity.getAssets().open(file),256),StandardCharsets.US_ASCII).trim();
    }

    private static byte[] fetch(String path,int max) throws Exception {
        boolean checking=CHANNEL.equals(path)||MIRROR.equals(path);
        URL url=new URL(checking?path:BASE+path);
        for(int i=0;i<5;i++){
            if(!"https".equals(url.getProtocol())||
              !((checking && i==0)||"github.com".equals(url.getHost())||"release-assets.githubusercontent.com".equals(url.getHost())||
                "objects.githubusercontent.com".equals(url.getHost())))throw new IOException();
            HttpsURLConnection c=(HttpsURLConnection)url.openConnection();
            try{
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(6000); c.setReadTimeout(checking?8000:40000);
                c.setUseCaches(false);
                if(checking)c.setRequestProperty("Accept","application/vnd.github.raw+json");
                c.setRequestProperty("User-Agent","Quinternion updater");
                c.setRequestProperty("Accept-Encoding","identity");
                int status=c.getResponseCode();
                if(status==404)return null;
                if(status>=300 && status<400){url=new URL(url,c.getHeaderField("Location"));continue;}
                if(status!=200||c.getContentLengthLong()>max)throw new IOException();
                return read(c.getInputStream(),max);
            }finally{c.disconnect();}
        }
        throw new IOException();
    }
    private static byte[] fromHex(String s){
        if(!s.matches("[a-fA-F0-9]+") || s.length()%2!=0)throw new IllegalArgumentException();
        byte[] b=new byte[s.length()/2];
        for(int i=0;i<b.length;i++)b[i]=(byte)Integer.parseInt(s.substring(2*i,2*i+2),16);
        return b;
    }
    private void validate(JSONObject envelope) throws Exception {
        String point=asset("update-public.hex");
        String raw=envelope.getString("signature");
        if(point.length()!=128||raw.length()!=128)throw new GeneralSecurityException();
        byte[] spki=fromHex("3059301306072a8648ce3d020106082a8648ce3d03010703420004"+point);
        Signature verifier=Signature.getInstance("SHA256withECDSA");
        verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(spki)));
        verifier.update(envelope.getString("payload").getBytes(StandardCharsets.UTF_8));
        // Android's EC provider expects ASN.1 integers rather than fixed-width r || s.
        byte[] r=new BigInteger(1,fromHex(raw.substring(0,64))).toByteArray();
        byte[] s=new BigInteger(1,fromHex(raw.substring(64))).toByteArray();
        ByteArrayOutputStream der=new ByteArrayOutputStream();
        der.write(48);der.write(r.length+s.length+4);
        der.write(2);der.write(r.length);der.write(r);
        der.write(2);der.write(s.length);der.write(s);
        if(!verifier.verify(der.toByteArray()))throw new GeneralSecurityException();
    }

    private static int version(String text) {
        if(!text.matches("(0|[1-9][0-9]?)\\.(0|[1-9][0-9]?)\\.(0|[1-9][0-9]?)"))throw new IllegalArgumentException();
        String[] p=text.split("\\.");
        return Integer.parseInt(p[0])*10000+Integer.parseInt(p[1])*100+Integer.parseInt(p[2]);
    }
    private PackageInfo installed() throws Exception {
        return activity.getPackageManager().getPackageInfo(activity.getPackageName(),PackageManager.GET_SIGNATURES);
    }
    synchronized String check() throws Cloud.Failure {
        name=null;verified=false;
        if(activity.getPackageName().endsWith(".preview"))return "unpublished";
        try{
            byte[] raw;
            try{raw=fetch(CHANNEL,65536);}catch(IOException ex){raw=null;}
            if(raw==null)raw=fetch(MIRROR,65536);
            if(raw==null)throw new IOException();
            JSONObject env=new JSONObject(new String(raw,StandardCharsets.UTF_8));
            validate(env);
            JSONObject info=new JSONObject(env.getString("payload"));
            if(!"P1r2y/Quinternion".equals(info.getString("project"))||
               !"android".equals(info.getString("channel"))||info.getJSONObject("files").length()!=1)throw new GeneralSecurityException();
            JSONObject apk=info.getJSONObject("files").optJSONObject("android");
            if(apk==null)throw new GeneralSecurityException();
            tag=apk.getString("version");
            if(!tag.equals(info.getString("version")))throw new GeneralSecurityException();
            String expected="Quinternion-"+tag+".apk";
            long length=apk.getLong("size");
            if(length<1||length>MAX)throw new GeneralSecurityException();
            size=(int)length;hash=apk.getString("sha256");
            if(!hash.matches("[a-f0-9]{64}")||!expected.equals(apk.getString("name")))throw new GeneralSecurityException();
            if(version(tag)<=version(installed().versionName))return "current";
            name=expected;
            return new JSONObject().put("version",tag).put("size",size).put("releases",info.getJSONArray("releases")).toString();
        }catch(IOException e){throw new Cloud.Failure("无法访问更新服务");}
        catch(Exception e){throw new Cloud.Failure("更新校验失败");}
    }
    synchronized void download() throws Cloud.Failure {
        verified=false;
        if(name==null)throw new Cloud.Failure("更新校验失败");
        try{
            byte[] data=fetch("/download/android-v"+tag+"/"+name,size);
            if(data==null||data.length!=size||!MessageDigest.isEqual(fromHex(hash),MessageDigest.getInstance("SHA-256").digest(data)))
                throw new GeneralSecurityException();
            File apk=new File(activity.getCacheDir(),"update.apk");
            try(FileOutputStream out=new FileOutputStream(apk)){out.write(data);out.getFD().sync();}
            PackageInfo next=activity.getPackageManager().getPackageArchiveInfo(apk.getPath(),PackageManager.GET_SIGNATURES);
            PackageInfo self=installed();
            if(next==null||!self.packageName.equals(next.packageName)||!tag.equals(next.versionName)||
                next.versionCode<=self.versionCode||self.signatures==null||self.signatures.length==0||
                !Arrays.equals(self.signatures,next.signatures))throw new GeneralSecurityException();
            verified=true;
        }catch(IOException e){throw new Cloud.Failure("下载更新失败");}
        catch(Exception e){throw new Cloud.Failure("更新校验失败");}
    }
    synchronized void install() throws Cloud.Failure {
        if(!verified)throw new Cloud.Failure("更新校验失败");
        try{
            if(!activity.getPackageManager().canRequestPackageInstalls()){
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.getPackageName())));
                throw new Cloud.Failure("需要安装授权");
            }
            Uri file=Uri.parse("content://"+activity.getPackageName()+".updates/update.apk");
            Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(file,"application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(install);
            verified=false;
        }catch(RuntimeException e){throw new Cloud.Failure("无法启动安装程序");}
    }
}
