package io.github.p1r2y.quinternion;

import android.content.Context;
import android.util.Base64;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

// One last-known-good gzip mirror, in addition to the existing twelve IndexedDB
// snapshots. A stopped or interrupted WebView can never replace a complete file.
final class BackupCopy {
    private static long current;
    private static int next;
    static synchronized String run(Context context,JSONObject args) throws Exception {
        File folder=new File(context.getFilesDir(),"backups");
        if(!folder.isDirectory()&&!folder.mkdirs())throw new Exception("backup");
        File pending=new File(folder,".latest.part"),target=new File(folder,"latest.json.gz");
        long at=args.getLong("at");
        int part=args.getInt("part");
        String data=args.getString("data");
        if(at<=0||part<0||part>=512||data.length()>524288)throw new Exception("backup");
        byte[] block=Base64.decode(data,Base64.NO_WRAP);
        if(part==0){
            if(block.length<10||(block[0]&255)!=31||(block[1]&255)!=139)throw new Exception("backup");
            next=0;current=at;
        }
        if(current!=at||next!=part||block.length==0)throw new Exception("backup");
        boolean last=args.getBoolean("last");
        try(FileOutputStream out=new FileOutputStream(pending,part!=0)){
            out.write(block);
            if(last)out.getFD().sync();
        }
        next++;
        if(last){
            Files.move(pending.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            next=0;current=0;
        }
        return "";
    }
}
