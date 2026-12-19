package io.github.p1r2y.quinternion;

import android.content.ClipboardManager;
import android.content.ClipData;
import android.content.Context;
import android.net.Uri;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

final class AgentFiles {
    private static final int CHUNK=384*1024,MAX=192*1024*1024;
    private static final String ID="[a-f0-9]{24}";
    private static Cloud.Failure bad(){return new Cloud.Failure("agent.file");}
    private static Cloud.Failure full(){return new Cloud.Failure("agent.fileLimit");}
    private static boolean valid(String s){
        return !s.isEmpty()&&s.codePointCount(0,s.length())<=96&&!s.startsWith(".")&&!s.endsWith(".")&&!s.endsWith(" ")
            &&!s.matches("(?s).*[\\p{Cntrl}<>:\"/\\\\|?*].*");
    }
    private static File dir(File parent,String name,boolean create)throws Exception{
        File d=new File(parent,name);
        if(create&&!d.exists()&&!d.mkdir())throw bad();
        if(!d.isDirectory()||Files.isSymbolicLink(d.toPath()))throw bad();
        return d;
    }
    private static File root(Context c,JSONObject q)throws Exception{
        String book=q.getString("book");
        if(!book.matches(ID))throw bad();
        return dir(dir(dir(c.getFilesDir(),"agent-data",true),"sessions",true),book,true);
    }
    private static File resolve(File root,JSONObject q,boolean create)throws Exception{
        String sid=q.getString("session"),kind=q.getString("kind"),id=q.getString("id"),name=q.getString("name");
        if(!sid.matches(ID)||!id.matches(ID)||!kind.matches("uploads|downloads")||!valid(name))throw bad();
        File target=new File(dir(dir(root,sid,create),kind,create),id+"--"+name);
        if(Files.isSymbolicLink(target.toPath()))throw bad();
        return target;
    }
    static File existing(Context c,JSONObject q)throws Exception{
        File target=resolve(root(c,q),q,false);
        if(!target.isFile()||target.length()>MAX||target.length()!=q.getLong("size"))throw new Cloud.Failure("agent.fileMissing");
        return target;
    }
    private static JSONArray list(File root,String sid)throws Exception{
        JSONArray rows=new JSONArray();
        File[] dirs=root.listFiles();
        if(dirs==null)throw bad();
        for(File d:dirs){
            if(!d.getName().matches(ID)||!d.isDirectory()||Files.isSymbolicLink(d.toPath())||!sid.isEmpty()&&!sid.equals(d.getName()))continue;
            for(String kind:new String[]{"uploads","downloads"}){
                File folder=new File(d,kind);
                if(!folder.isDirectory()||Files.isSymbolicLink(folder.toPath()))continue;
                File[] files=folder.listFiles();
                if(files==null)continue;
                for(File f:files){
                    String[] parts=f.getName().split("--",2);
                    if(parts.length!=2||!parts[0].matches(ID)||!valid(parts[1])||!f.isFile()||f.length()>MAX||Files.isSymbolicLink(f.toPath()))continue;
                    rows.put(new JSONObject().put("id",parts[0]).put("name",parts[1]).put("session",d.getName())
                        .put("kind",kind).put("size",f.length()).put("at",f.lastModified()));
                    if(rows.length()>1024)throw full();
                }
            }
        }
        return rows;
    }
    private static String clipboard(Context c)throws Exception{
        ClipboardManager manager=(ClipboardManager)c.getSystemService(Context.CLIPBOARD_SERVICE);
        ClipData clip=manager.getPrimaryClip();
        Uri uri=clip!=null&&clip.getItemCount()>0?clip.getItemAt(0).getUri():null;
        if(uri==null||!"content".equals(uri.getScheme()))throw bad();
        String type=c.getContentResolver().getType(uri);
        if(type==null||!type.matches("image/(png|jpeg|webp|gif)"))throw bad();
        try(InputStream in=c.getContentResolver().openInputStream(uri);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            byte[] b=new byte[65536];int n;
            while((n=in.read(b))!=-1){
                if(n+bytes.size()>8*1024*1024)throw full();
                bytes.write(b,0,n);
            }
            return new JSONObject().put("type",type).put("data",Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP)).toString();
        }
    }
    static synchronized String invoke(Context c,AgentSettings settings,JSONObject q)throws Exception{
        String action=q.getString("action"),sid=q.optString("session");
        if(action.equals("clipboard"))return clipboard(c);
        File root=root(c,q);
        if(action.equals("list")&&(sid.isEmpty()||sid.matches(ID)))return list(root,sid).toString();
        if(!sid.matches(ID))throw bad();
        if(action.matches("load_chat|save_chat|delete_chat")){
            File file=new File(root,sid+".qchat");
            if(Files.isSymbolicLink(file.toPath()))throw bad();
            String value=settings.chat(file,q.getString("book")+"-"+sid,action.equals("save_chat")?q.getString("value"):null);
            if(action.equals("load_chat"))return value==null?"null":JSONObject.quote(value);
            if(action.equals("delete_chat")&&value!=null&&!file.delete())throw bad();
            return "true";
        }
        File target=resolve(root,q,action.equals("put"));
        File part=new File(target.getParentFile(),"."+q.getString("id")+".part");
        if(Files.isSymbolicLink(part.toPath()))throw bad();
        int offset=q.optInt("offset",0);
        if(offset<0||offset>MAX||offset%CHUNK!=0)throw bad();
        if(action.equals("abort")){if(part.isFile())part.delete();return "null";}
        if(action.equals("put")){
            long size=q.getLong("size");
            String raw=q.getString("data");
            if(size<1||size>MAX||raw.length()>524288)throw full();
            byte[] bytes=Base64.decode(raw,Base64.NO_WRAP);
            if(offset>=size||bytes.length!=Math.min(CHUNK,size-offset)||target.exists())throw bad();
            if(offset==0){
                JSONArray rows=list(root,"");long used=0;
                for(int i=0;i<rows.length();i++)used+=rows.getJSONObject(i).getLong("size");
                if(rows.length()>=1000||used+size>1024L*1024*1024)throw full();
                if(!part.createNewFile())throw bad();
            }
            if(!part.isFile()||part.length()!=offset)throw bad();
            try(FileOutputStream out=new FileOutputStream(part,true)){
                out.write(bytes);if(offset+bytes.length==size)out.getFD().sync();
            }
            if(offset+bytes.length==size)Files.move(part.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE);
            return "true";
        }
        File file=existing(c,q);
        if(action.equals("remove")){Files.delete(file.toPath());return "true";}
        if(!action.equals("get")||offset>=file.length())throw bad();
        try(RandomAccessFile in=new RandomAccessFile(file,"r")){
            byte[] data=new byte[(int)Math.min(CHUNK,file.length()-offset)];
            in.seek(offset);in.readFully(data);
            return JSONObject.quote(Base64.encodeToString(data,Base64.NO_WRAP));
        }
    }
}
