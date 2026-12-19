package io.github.p1r2y.quinternion;

import android.content.Context;
import android.util.Base64;
import org.json.JSONObject;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;

final class ImageCache {
    private static final int ONE=4*1024*1024;
    private static String digest(byte[] data) throws Exception {
        StringBuilder result=new StringBuilder(64);
        for(byte b:MessageDigest.getInstance("SHA-256").digest(data)) {
            result.append(Character.forDigit((b>>4)&15,16)).append(Character.forDigit(b&15,16));
        }
        return result.toString();
    }
    private static boolean valid(byte[] data,String hash) throws Exception {
        return data.length>=12 && data.length<=ONE && data[0]=='R' && data[1]=='I' &&
            data[2]=='F' && data[3]=='F' && data[8]=='W' && data[9]=='E' && data[10]=='B' &&
            data[11]=='P' && digest(data).equals(hash);
    }
    static synchronized String run(Context context,JSONObject args) throws Exception {
        String action=args.getString("action"),scope=args.optString("scope"),hash=args.optString("hash");
        File folder=new File(context.getCacheDir(),"images");
        if(!folder.isDirectory()&&!folder.mkdirs())throw new Exception("cache");
        if(!action.equals("clear")&&!action.equals("size")){
            if(scope.isEmpty()||scope.length()>1024||!hash.matches("[0-9a-f]{64}"))throw new Exception("cache");
            String key=digest((scope+"/"+hash).getBytes(StandardCharsets.UTF_8));
            File file=new File(folder,"qi-"+key+".webp");
            if(Files.isSymbolicLink(file.toPath()))throw new Exception("cache");
            if(action.equals("get")){
                if(!file.isFile()||file.length()>ONE)return "";
                byte[] data=Files.readAllBytes(file.toPath());
                return valid(data,hash)?Base64.encodeToString(data,Base64.NO_WRAP):"";
            }
            if(action.equals("remove")){Files.deleteIfExists(file.toPath());return "";}
            String raw=args.getString("data");
            if(!action.equals("put")||raw.length()>5700000)throw new Exception("cache");
            byte[] bytes=Base64.decode(raw,Base64.NO_WRAP);
            if(!valid(bytes,hash))throw new Exception("cache");
            Files.deleteIfExists(file.toPath());
            Files.write(file.toPath(),bytes,StandardOpenOption.CREATE_NEW);
        }
        File[] entries=folder.listFiles(f->f.getName().matches("qi-[0-9a-f]{64}\\.webp") &&
            !Files.isSymbolicLink(f.toPath())&&f.isFile());
        if(entries==null)throw new Exception("cache");
        long size=0;
        for(File file:entries)size+=file.length();
        if(!action.equals("size")){
            Arrays.sort(entries,Comparator.comparingLong(File::lastModified));
            int count=entries.length;
            for(File file:entries){
                if(!action.equals("clear")&&count<=256&&size<=64L*1024*1024)break;
                long bytes=file.length();
                if(file.delete()){size-=bytes;count--;}
            }
        }
        return Long.toString(size);
    }
}
