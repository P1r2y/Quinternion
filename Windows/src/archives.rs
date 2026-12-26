use crate::storage::KINDS;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use rusqlite::{params, Connection, OpenFlags};
use serde_json::{json,Value};
use std::{fs, io::{Read,Write}, path::Path};

// Read a consistent WAL snapshot on a separate connection. Copy each JSON
// record directly into the compressor without loading or decoding the book.
fn snapshot(dir:&Path) -> Result<Vec<u8>,Box<dyn std::error::Error>> {
    let mut source=Connection::open_with_flags(dir.join("workspace.sqlite3"),OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let tx=source.transaction()?;
    let mut zip=GzEncoder::new(Vec::new(),Compression::fast());
    zip.write_all(b"{")?;
    {
        let mut meta=tx.prepare("SELECT key,value FROM meta WHERE substr(key,1,1)!='_' AND key NOT IN ('cloud','team')")?;
        let mut rows=meta.query([])?;
        let mut first=true;
        while let Some(r)=rows.next()? {
            if !first { zip.write_all(b",")?; }
            first=false;
            serde_json::to_writer(&mut zip,r.get_ref(0)?.as_str()?)?;
            zip.write_all(b":")?;
            zip.write_all(r.get_ref(1)?.as_str()?.as_bytes())?;
        }
        if first {return Err("作品为空".into());}
        let mut select=tx.prepare("SELECT value FROM records WHERE kind=?1 ORDER BY position")?;
        for kind in KINDS {
            write!(&mut zip,",\"{}\":[",kind)?;
            let mut rows=select.query([kind])?;
            let mut first=true;
            while let Some(r)=rows.next()? {
                if !first {zip.write_all(b",")?;}
                first=false;
                zip.write_all(r.get_ref(0)?.as_str()?.as_bytes())?;
            }
            zip.write_all(b"]")?;
        }
    }
    zip.write_all(b"}")?;
    tx.commit()?;
    Ok(zip.finish()?)
}

pub fn archive(dir:&Path,action:&str,id:Option<i64>,keep:usize) -> Result<Value,Box<dyn std::error::Error>> {
    let folder=dir.join("backups");
    fs::create_dir_all(&folder)?;
    let mut conn=Connection::open(folder.join("automatic.sqlite3"))?;
    conn.execute_batch("CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL,data BLOB NOT NULL)")?;
    match action {
        "save" => {
            let data=snapshot(dir)?;
            let now=chrono::Utc::now().timestamp_millis();
            let tx=conn.transaction()?;
            tx.execute("INSERT INTO snapshots(at,data) VALUES(?,?)",params![now,data])?;
            tx.execute("DELETE FROM snapshots WHERE id IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT -1 OFFSET ?1)",[keep.clamp(1,50)])?;
            tx.commit()?;
            Ok(json!(now))
        }
        "list" => {
            let mut list=Vec::new();
            let mut stmt=conn.prepare("SELECT id,at,length(data) FROM snapshots ORDER BY id DESC")?;
            let mut rows=stmt.query([])?;
            while let Some(r)=rows.next()? {
                list.push(json!({"id":r.get::<_,i64>(0)?,"at":r.get::<_,i64>(1)?,"bytes":r.get::<_,i64>(2)?}));
            }
            Ok(Value::Array(list))
        }
        "read" => {
            let bytes:Vec<u8>=conn.query_row("SELECT data FROM snapshots WHERE id=?",[id],|r|r.get(0))?;
            let mut raw=String::new();
            GzDecoder::new(&bytes[..]).read_to_string(&mut raw)?;
            Ok(Value::String(raw))
        }
        _=>Err("备份操作无效".into())
    }
}
