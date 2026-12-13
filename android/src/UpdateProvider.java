package io.github.p1r2y.quinternion;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

// Only the system installer receives a temporary read grant for the verified APK.
public final class UpdateProvider extends ContentProvider {
    private File apk(Uri uri) {
        if(!"/update.apk".equals(uri.getPath()))throw new IllegalArgumentException();
        return new File(getContext().getCacheDir(),"update.apk");
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return "application/vnd.android.package-archive";}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if(!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(apk(uri),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] names,String selection,String[] args,String sort){
        File file=apk(uri);
        if(names==null)names=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor cursor=new MatrixCursor(names);
        MatrixCursor.RowBuilder row=cursor.newRow();
        for(String name:names)row.add(OpenableColumns.DISPLAY_NAME.equals(name)?file.getName():
            OpenableColumns.SIZE.equals(name)?Long.valueOf(file.length()):null);
        return cursor;
    }
    @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String s,String[] args){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues v,String s,String[] args){throw new UnsupportedOperationException();}
}
