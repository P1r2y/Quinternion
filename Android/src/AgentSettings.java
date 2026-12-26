package io.github.p1r2y.quinternion;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// Called on the serial settings executor. No manuscript storage is moved.
final class AgentSettings {
    static final int FLAGS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final String FILE = "Quinternion-Android.qsettings";
    private static final String IMAGE = "appearance.backgroundImage";
    private static final String ALIAS = "quinternion.settings.v1";
    private static final int LIMIT = 4 * 1024 * 1024, IV = 12, TAG = 16;
    private static final byte[] MAGIC = {'Q','A','S',1};
    private static final byte[] METRICS = {'Q','A','D',1};
    private static final byte[] LOCATION = {'Q','A','L',1};
    private final Context context;
    private final Cloud cloud;

    AgentSettings(Context context, Cloud cloud) {
        this.context = context;
        this.cloud = cloud;
    }

    void prepare() {
        for (File dir : new File[]{home(), dataDir(), new File(context.getFilesDir(), "backups"),
                new File(context.getCacheDir(), "images")}) {
            if (!dir.isDirectory()) dir.mkdirs();
        }
    }

    private static Cloud.Failure config() { return new Cloud.Failure("agent.config"); }
    private static Cloud.Failure storage() { return new Cloud.Failure("agent.storage"); }

    // Inspect all keys, including objects nested inside arrays. Only sealed
    // endpoint credentials bound to the declared URL and protocol are allowed.
    private void inspect(JsonReader in, String section, int depth) throws Exception {
        if (depth > 48) throw config();
        if (in.peek() == JsonToken.BEGIN_ARRAY) {
            in.beginArray();
            while (in.hasNext()) inspect(in, "", depth + 1);
            in.endArray();
            return;
        }
        if (in.peek() != JsonToken.BEGIN_OBJECT) { in.skipValue(); return; }
        boolean endpoint = section.equals("api") || section.equals("search");
        String auth = null, url = null, kind = null;
        HashSet<String> seen = new HashSet<>();
        in.beginObject();
        while (in.hasNext()) {
            String field = in.nextName();
            if (!seen.add(field)) throw config();
            String key = field.toLowerCase(Locale.ROOT).replace("_", "").replace("-", "");
            switch (key) {
                case "key": case "token": case "agentkey": case "apikey": case "secret": case "searchkey":
                case "password": case "authorization": case "accesstoken": case "refreshtoken":
                    throw config();
                case "auth":
                    if (!endpoint || !"auth".equals(field) || in.peek() != JsonToken.STRING) throw config();
                    auth = in.nextString();
                    continue;
                default: break;
            }
            if (endpoint && "url".equals(field)) url = in.nextString();
            else if (endpoint && "kind".equals(field)) kind = in.nextString();
            else {
                boolean child = depth == 0 && "agent".equals(field) ||
                    "agent".equals(section) && ("api".equals(field) || "search".equals(field));
                if (child && in.peek() != JsonToken.BEGIN_OBJECT && in.peek() != JsonToken.NULL) throw config();
                inspect(in, child ? field : "", depth + 1);
            }
        }
        in.endObject();
        if (endpoint) {
            if (auth == null || auth.length() > 32768 || url == null || kind == null ||
                !(section.equals("search") ? kind.equals("search") : kind.matches("chat|responses"))) throw config();
            JSONObject pair = cloud.open(auth);
            if (!url.equals(pair.optString("agent_url")) || !kind.equals(pair.optString("kind")) ||
                !(pair.opt("agent_key") instanceof String)) throw config();
        }
    }

    private byte[] validate(String value) throws Cloud.Failure {
        if (value == null) throw config();
        if (value.length() > LIMIT) throw new Cloud.Failure("agent.limit");
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > LIMIT) throw new Cloud.Failure("agent.limit");
        try (JsonReader in = new JsonReader(new StringReader(value))) {
            if (in.peek() != JsonToken.BEGIN_OBJECT) throw config();
            inspect(in, "", 0);
            if (in.peek() != JsonToken.END_DOCUMENT) throw config();
        } catch (Exception e) { throw config(); }
        return bytes;
    }

    void checkPickerInput(JSONObject args) throws Cloud.Failure {
        if (!(args.opt("value") instanceof String)) throw config();
        validate((String)args.opt("value"));
    }

    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS, null);
        if (!create) throw storage();
        KeyGenerator gen = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return gen.generateKey();
    }

    private static byte[] seal(byte[] plain, byte[] magic) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        cipher.updateAAD(magic);
        byte[] iv = cipher.getIV();
        if (iv.length != IV) throw storage();
        byte[] data = Arrays.copyOf(magic, magic.length + IV + plain.length + TAG);
        System.arraycopy(iv, 0, data, magic.length, IV);
        int size = cipher.doFinal(plain, 0, plain.length, data, magic.length + IV);
        if (size != plain.length + TAG) throw storage();
        return data;
    }

    private String open(byte[] data, byte[] magic) throws Cloud.Failure {
        if (data == null) return null;
        int start = magic.length + IV;
        if (data.length < start + TAG || !Arrays.equals(magic, Arrays.copyOf(data, magic.length))) throw storage();
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, data, magic.length, IV));
            cipher.updateAAD(magic);
            String value = new String(cipher.doFinal(data, start, data.length - start), StandardCharsets.UTF_8);
            validate(value);
            return value;
        } catch (Exception e) { throw storage(); }
    }

    private static byte[] read(InputStream input, int limit) throws Exception {
        if (input == null) throw storage();
        try (InputStream stream = input; ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            int n;
            while ((n = stream.read(buffer)) != -1) {
                if (bytes.size() + n > limit) throw new Cloud.Failure("agent.limit");
                bytes.write(buffer, 0, n);
            }
            return bytes.toByteArray();
        }
    }

    synchronized String chat(File path, String scope, String value) throws Exception {
        byte[] header=("QAC1-"+scope).getBytes(StandardCharsets.UTF_8);
        String prior=open(readLocal(path,LIMIT+header.length+IV+TAG),header);
        if(value!=null&&!value.equals(prior))writeLocal(path,seal(validate(value),header));
        return prior;
    }

    private File home() { return new File(context.getFilesDir(), "settings"); }
    private File dataDir() { return new File(context.getFilesDir(), "agent-data"); }
    private byte[] readLocal(File path, int limit) throws Exception {
        AtomicFile file = new AtomicFile(path);
        try { return read(file.openRead(), limit); }
        catch (FileNotFoundException e) {
            if (file.getBaseFile().exists()) throw e;
            return null;
        }
    }
    private void writeLocal(File path, byte[] data) throws Exception {
        AtomicFile file = new AtomicFile(path);
        FileOutputStream out = file.startWrite();
        try {
            out.write(data);
            out.getFD().sync();
            file.finishWrite(out);
        } catch (Exception e) { file.failWrite(out); throw e; }
        if (!Arrays.equals(data, readLocal(path, data.length))) throw storage();
    }

    private final class Directory {
        final Uri tree;
        final String label, filename;
        final ContentResolver resolver = context.getContentResolver();
        Directory(Uri tree, String label) {
            this(tree, label, FILE);
        }
        Directory(Uri tree, String label, String filename) {
            this.tree = tree;
            this.filename = filename;
            this.label = tree == null ? home().getAbsolutePath() : label;
        }
        JSONObject info() throws Exception {
            return new JSONObject().put("location", label).put("custom", tree != null);
        }
        Uri find() throws Exception {
            if (tree == null) return null;
            Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Uri found = null;
            try (Cursor rows = resolver.query(list, new String[]{Document.COLUMN_DOCUMENT_ID,
                    Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE}, null, null, null)) {
                if (rows == null || rows.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING)) throw storage();
                while (rows.moveToNext()) {
                    if (!filename.equalsIgnoreCase(rows.getString(1))) continue;
                    if (found != null || !filename.equals(rows.getString(1)) ||
                        Document.MIME_TYPE_DIR.equals(rows.getString(2))) throw storage();
                    found = DocumentsContract.buildDocumentUriUsingTree(tree, rows.getString(0));
                }
            }
            return found;
        }
        byte[] bytes(Uri target) throws Exception {
            int limit = filename.equals(FILE) ? LIMIT + MAGIC.length + IV + TAG :
                filename.endsWith(".webp") ? LIMIT : 128*1024;
            if (tree == null) return readLocal(new File(home(), filename), limit);
            return target == null ? null : read(resolver.openInputStream(target), limit);
        }
        void write(Uri target, byte[] data, byte[] prior) throws Exception {
            if (tree == null) { writeLocal(new File(home(), filename), data); return; }
            if (target == null) {
                Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                String mime = filename.equals(FILE) ? "application/octet-stream" :
                    filename.endsWith(".webp") ? "image/webp" : "application/json";
                target = DocumentsContract.createDocument(resolver, parent, mime, filename);
                if (target == null || !target.equals(find()) || bytes(target).length != 0) throw storage();
            } else if (!target.equals(find()) || !Arrays.equals(prior, bytes(target))) throw storage();
            try {
                put(target, data);
                if (!Arrays.equals(data, bytes(target))) throw storage();
            } catch (Exception e) {
                // SAF has no general atomic replace. Restore the authenticated
                // previous bytes, or discard only our own new document.
                if (prior != null) put(target, prior);
                else DocumentsContract.deleteDocument(resolver, target);
                throw e;
            }
        }
        void put(Uri target, byte[] data) throws Exception {
            try (OutputStream out = resolver.openOutputStream(target, "wt")) {
                if (out == null) throw storage();
                out.write(data);
            }
        }
    }

    private Directory picture(Directory base, String name) throws Exception {
        if (!name.matches("qi-bg-[0-9a-f]{64}\\.webp")) throw config();
        return new Directory(base.tree, base.label, name);
    }
    private byte[] pictureBytes(Directory image, Uri target) throws Exception {
        byte[] bytes = image.bytes(target);
        if (bytes != null && !ImageCache.valid(bytes, image.filename.substring(6, 70))) throw storage();
        return bytes;
    }
    // Only a verified app-generated WebP may be removed. An unrelated or
    // externally replaced file in the user's selected folder stays intact.
    private void retire(Directory base, String name) {
        if (name.isEmpty()) return;
        try {
            Directory image = picture(base, name);
            Uri uri = image.find();
            if (pictureBytes(image, uri) == null) return;
            if (base.tree == null) new AtomicFile(new File(home(), name)).delete();
            else if (uri != null && uri.equals(image.find())) DocumentsContract.deleteDocument(image.resolver, uri);
        } catch (Exception ignored) {}
    }
    private boolean prepare(Directory image, String data) throws Exception {
        Uri target = image.find();
        if (pictureBytes(image, target) != null) return false;
        if (data.length() > (LIMIT + 2) / 3 * 4) throw config();
        byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        if (!ImageCache.valid(bytes, image.filename.substring(6, 70))) throw config();
        image.write(target, bytes, null);
        return true;
    }

    private Directory current() throws Exception {
        String data = open(readLocal(new File(home(), "location.qdata"), 65536 + LOCATION.length + IV + TAG), LOCATION);
        if (data == null) return new Directory(null, null);
        JSONObject pointer = new JSONObject(data);
        return new Directory(pointer.getBoolean("custom") ? Uri.parse(pointer.getString("tree")) : null,
            pointer.getString("location"));
    }
    private void release(Uri tree) {
        if (tree == null) return;
        try { context.getContentResolver().releasePersistableUriPermission(tree, FLAGS); }
        catch (RuntimeException ignored) {}
    }
    private Directory selected(Uri uri) throws Exception {
        String id = DocumentsContract.getTreeDocumentId(uri);
        Uri dir = DocumentsContract.buildDocumentUriUsingTree(uri, id);
        try (Cursor row = context.getContentResolver().query(dir,
                new String[]{Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE}, null, null, null)) {
            if (row == null || !row.moveToFirst() || !Document.MIME_TYPE_DIR.equals(row.getString(1))) throw storage();
            String label = row.getString(0);
            return new Directory(uri, id.contains("/") || label == null || label.isEmpty() ? id : label);
        }
    }

    String run(JSONObject args, Uri picked, int flags) throws Exception {
        String action = args.optString("action");
        if ("data_load".equals(action) || "data_save".equals(action)) {
            JSONObject info = new JSONObject().put("location", dataDir().getAbsolutePath()).put("custom", false);
            File path = new File(dataDir(), "metrics.qdata");
            String existing = open(readLocal(path, LIMIT + METRICS.length + IV + TAG), METRICS);
            if ("data_load".equals(action)) info.put("value", existing == null ? JSONObject.NULL : existing);
            else {
                if (!(args.opt("value") instanceof String)) throw config();
                String value = args.getString("value");
                if (!value.equals(existing)) writeLocal(path, seal(validate(value), METRICS));
                info.put("value", value);
            }
            return info.toString();
        }
        Directory old = current();
        if ("options_image".equals(action)) {
            Directory image = picture(old, args.getString("value"));
            byte[] bytes = pictureBytes(image, image.find());
            return bytes == null ? "null" : JSONObject.quote(Base64.encodeToString(bytes, Base64.NO_WRAP));
        }
        if ("options_read".equals(action) || "options_write".equals(action)) {
            Directory directory=new Directory(old.tree,old.label,"setting.json");
            Uri target=directory.find();
            byte[] previous=directory.bytes(target);
            String text=previous==null?null:new String(previous,StandardCharsets.UTF_8);
            if ("options_write".equals(action)) {
                JSONObject request=new JSONObject(args.getString("value"));
                Object expected=request.get("previous");
                if (text==null?expected!=JSONObject.NULL:!text.equals(expected)) throw new Cloud.Failure("settings.changed");
                String prior="";
                if(text!=null)try{prior=new JSONObject(text).optString(IMAGE,"");}catch(Exception ignored){}
                text=request.getString("content");
                byte[] data=text.getBytes(StandardCharsets.UTF_8);
                if (data.length>128*1024) throw config();
                JSONObject options=new JSONObject(text);
                for(java.util.Iterator<String> it=options.keys();it.hasNext();){
                    if(!it.next().matches("appearance\\.(theme|colors|transparency|backgroundImage|imageOpacity|uiFont)|editor\\.(fontFamily|fontSize|lineHeight|measure|minimap)|backup\\.(format|include|history|perChapter|historyMB)|history\\.(perChapter|maxMB|intervalMinutes|backupCopies)|agent\\.(showSpeed|showContext|showUsage)|ui\\.(scale|language)"))throw config();
                }
                String name=options.optString(IMAGE,"");
                Directory image=name.isEmpty()?null:picture(old,name);
                boolean changing=!prior.equals(name);
                boolean created=image!=null && (changing || request.has("image")) &&
                    prepare(image,request.optString("image",""));
                try{
                    if(!Arrays.equals(data,previous)){
                        if(created && !Arrays.equals(previous,directory.bytes(directory.find())))throw new Cloud.Failure("settings.changed");
                        directory.write(target,data,previous);
                    }
                }catch(Exception e){
                    if(created && Arrays.equals(previous,directory.bytes(directory.find())))retire(old,name);
                    throw e;
                }
                if(changing)retire(old,prior);
            }
            return new JSONObject().put("value",text==null?JSONObject.NULL:text).toString();
        }
        if ("load".equals(action)) {
            String value = open(old.bytes(old.find()), MAGIC);
            if (value == null && old.tree != null) throw storage();
            return old.info().put("value", value == null ? JSONObject.NULL : value).toString();
        }
        boolean pick = "pick".equals(action), reset = "reset".equals(action);
        if (!pick && !reset && !"save".equals(action)) throw config();
        if (!(args.opt("value") instanceof String)) throw config();
        String value = args.getString("value");
        byte[] plain = validate(value);
        if (pick && picked == null) return old.info().put("cancelled", true).put("value", value).toString();
        boolean acquired = false, switched = false;
        try {
            if (pick) {
                if (!"content".equals(picked.getScheme()) || !DocumentsContract.isTreeUri(picked) ||
                    (flags & FLAGS) != FLAGS) throw storage();
                context.getContentResolver().takePersistableUriPermission(picked, FLAGS);
                acquired = !picked.equals(old.tree);
            }
            Directory dest = pick ? selected(picked) : reset ? new Directory(null, null) : old;
            Uri file = dest.find();
            byte[] prior = dest.bytes(file);
            String existing = open(prior, MAGIC);
            if (pick && existing != null) value = existing;
            else if (!value.equals(existing)) dest.write(file, seal(plain, MAGIC), prior);
            JSONObject result = dest.info().put("value", value);
            if (pick || reset) {
                JSONObject pointer = dest.info();
                if (pick) pointer.put("tree", picked.toString());
                byte[] encoded = pointer.toString().getBytes(StandardCharsets.UTF_8);
                if (encoded.length > 65536) throw storage();
                writeLocal(new File(home(), "location.qdata"), seal(encoded, LOCATION));
                switched = true;
                if (old.tree != null && !old.tree.equals(dest.tree)) release(old.tree);
            }
            return result.toString();
        } finally {
            if (acquired && !switched) release(picked);
        }
    }
}
