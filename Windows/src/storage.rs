use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

pub const KINDS: [&str; 8] = [
    "chapters", "people", "queue", "story", "boards", "maps", "trash", "versions",
];
type Result<T> = std::result::Result<T, String>;
fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Record {
    pub kind: String,
    pub id: String,
    pub position: i64,
    pub value: Value,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Removed {
    pub kind: String,
    pub id: String,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct TextEdit {
    from: usize,
    to: usize,
    insert: String,
}

impl TextEdit {
    fn apply(self, mut text: String) -> Result<String> {
        // Editor offsets count UTF-16 units. A transaction must never split a
        // surrogate pair or apply a range from another revision.
        if self.from > self.to {
            return Err("正文位置无效".into());
        }
        let mut offset = 0;
        let mut start = None;
        let mut end = None;
        for (at, ch) in text.char_indices() {
            if offset == self.from {
                start = Some(at);
            }
            if offset == self.to {
                end = Some(at);
                break;
            }
            if offset > self.to {
                break;
            }
            offset += ch.len_utf16();
        }
        if offset == self.to && end.is_none() {
            end = Some(text.len());
            if self.from == self.to {
                start = end;
            }
        }
        let (Some(from), Some(to)) = (start, end) else {
            return Err("正文位置无效".into());
        };
        text.replace_range(from..to, &self.insert);
        Ok(text)
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Patch {
    pub revision: i64,
    pub meta: Map<String, Value>,
    pub upserts: Vec<Record>,
    pub deletes: Vec<Removed>,
    #[serde(default)]
    pub shadow: Map<String, Value>,
    #[serde(default, rename = "copyShadow")]
    pub copy_shadow: Vec<String>,
    #[serde(default, rename = "chapterEdits")]
    pub chapter_edits: std::collections::HashMap<String, TextEdit>,
}

pub fn decode_patch(data: &[u8]) -> Result<Patch> {
    serde_json::from_slice(data).map_err(error)
}

pub struct LocalStore {
    conn: Connection,
    pub dir: PathBuf,
    backup_day: String,
}
impl LocalStore {
    pub fn open(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir).map_err(error)?;
        let conn = Connection::open(dir.join("workspace.sqlite3")).map_err(error)?;
        conn.busy_timeout(Duration::from_secs(5)).map_err(error)?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
            CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY(kind,id));
            CREATE INDEX IF NOT EXISTS records_order ON records(kind,position);").map_err(error)?;
        let mut store = Self {
            conn,
            dir: dir.into(),
            backup_day: String::new(),
        };
        if store.meta("id")?.is_none() {
            let legacy = dir.join("workspace.json");
            if legacy.exists() {
                let content = fs::read(&legacy).map_err(error)?;
                let value: Value = serde_json::from_slice(&content)
                    .map_err(|_| "作品文件读取失败，原文件已保留".to_string())?;
                let state = value.get("state").ok_or("作品文件格式无效")?;
                let revision = value.get("revision").and_then(Value::as_i64).unwrap_or(0);
                store.import(state, revision)?;
            }
        }
        Ok(store)
    }
    fn meta(&self, key: &str) -> Result<Option<Value>> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT value FROM meta WHERE key=?1", [key], |row| {
                row.get(0)
            })
            .optional()
            .map_err(error)?;
        raw.map(|v| serde_json::from_str(&v).map_err(error))
            .transpose()
    }
    pub fn revision(&self) -> Result<i64> {
        Ok(self
            .meta("_revision")?
            .and_then(|v| v.as_i64())
            .unwrap_or(0))
    }
    pub fn load(&self) -> Result<Value> {
        if self.meta("id")?.is_none() {
            return Ok(json!({"revision":0,"state":null}));
        }
        let mut state = Map::new();
        let mut stmt = self
            .conn
            .prepare("SELECT key,value FROM meta WHERE substr(key,1,1)!='_'")
            .map_err(error)?;
        for pair in stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(error)?
        {
            let (k, v) = pair.map_err(error)?;
            state.insert(k, serde_json::from_str(&v).map_err(error)?);
        }
        let mut stmt = self
            .conn
            .prepare("SELECT value,position FROM records WHERE kind=?1 ORDER BY position")
            .map_err(error)?;
        let mut chapter_positions = Vec::new();
        for kind in KINDS {
            let mut items = Vec::new();
            for raw in stmt
                .query_map([kind], |r| {
                    if kind == "chapters" {
                        chapter_positions.push(r.get::<_, i64>(1)?);
                    }
                    r.get::<_, String>(0)
                })
                .map_err(error)?
            {
                items.push(serde_json::from_str::<Value>(&raw.map_err(error)?).map_err(error)?);
            }
            state.insert(kind.into(), Value::Array(items));
        }
        if let Some(Value::Object(cloud)) = state.get_mut("cloud") {
            let mut baseline = Map::new();
            let mut query = self
                .conn
                .prepare("SELECT id, value FROM records WHERE kind='cloud'")
                .map_err(error)?;
            for row in query
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(error)?
            {
                let (key, raw) = row.map_err(error)?;
                baseline.insert(key, serde_json::from_str(&raw).map_err(error)?);
            }
            cloud.insert("base".to_owned(), Value::Object(baseline));
        }
        Ok(Value::Object(Map::from_iter([
            ("revision".into(),Value::from(self.revision()?)),
            ("state".into(),Value::Object(state)),
            ("chapterPositions".into(),Value::from(chapter_positions)),
        ])))
    }
    fn import(&mut self, state: &Value, revision: i64) -> Result<()> {
        if state.get("version") != Some(&json!(1)) || !state.get("id").is_some_and(Value::is_string)
        {
            return Err("作品数据无效".into());
        }
        let mut patch = Patch {
            revision: 0,
            meta: Map::new(),
            upserts: Vec::new(),
            deletes: Vec::new(),
            shadow: Map::new(),
            copy_shadow: Vec::new(),
            chapter_edits: Default::default(),
        };
        for (k, v) in state.as_object().ok_or("作品数据无效")? {
            if !KINDS.contains(&k.as_str()) {
                patch.meta.insert(k.clone(), v.clone());
            }
        }
        for kind in KINDS {
            for (position, v) in state
                .get(kind)
                .and_then(Value::as_array)
                .ok_or("作品数据不完整")?
                .iter()
                .enumerate()
            {
                patch.upserts.push(Record {
                    kind: kind.into(),
                    id: v
                        .get("id")
                        .and_then(Value::as_str)
                        .ok_or("编号无效")?
                        .into(),
                    position: position as i64,
                    value: v.clone(),
                });
            }
        }
        self.commit(patch, revision)?;
        Ok(())
    }
    pub fn save(&mut self, patch: Patch) -> Result<i64> {
        if self.revision()? != patch.revision {
            return Err("作品版本已改变，请重新打开".into());
        }
        self.backup()?;
        let next = patch.revision + 1;
        self.commit(patch, next)?;
        Ok(next)
    }
    fn commit(&mut self, patch: Patch, next: i64) -> Result<()> {
        for record in &patch.upserts {
            if !KINDS.contains(&record.kind.as_str())
                || record.id.is_empty()
                || record.value.get("id").and_then(Value::as_str) != Some(record.id.as_str())
            {
                return Err("记录无效".into());
            }
        }
        if patch
            .meta
            .keys()
            .any(|k| k.starts_with('_') || KINDS.contains(&k.as_str()))
        {
            return Err("字段无效".into());
        }
        let tx = self
            .conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(error)?;
        let current: Option<String> = tx
            .query_row("SELECT value FROM meta WHERE key='_revision'", [], |row| {
                row.get(0)
            })
            .optional()
            .map_err(error)?;
        if current
            .as_deref()
            .unwrap_or("0")
            .parse::<i64>()
            .map_err(error)?
            != patch.revision
        {
            return Err("作品版本已改变，请重新打开".into());
        }
        // The last acknowledged cloud revision, its baseline and local edits
        // are committed together. Unchanged chapters never cross IPC again.
        if patch.meta.get("cloud").is_some_and(Value::is_null) {
            tx.execute("DELETE FROM records WHERE kind='cloud'", [])
                .map_err(error)?;
        }
        if !patch.shadow.is_empty() {
            let mut put=tx.prepare_cached("INSERT OR REPLACE INTO records(kind,id,position,value) VALUES('cloud',?1,0,?2)").map_err(error)?;
            let mut remove = tx
                .prepare_cached("DELETE FROM records WHERE kind='cloud' AND id=?1")
                .map_err(error)?;
            for (key, value) in patch.shadow {
                if value.is_null() {
                    remove.execute([key]).map_err(error)?;
                } else {
                    put.execute(params![key, value.to_string()])
                        .map_err(error)?;
                }
            }
        }
        for (key, value) in patch.meta {
            tx.execute("INSERT INTO meta(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,value.to_string()]).map_err(error)?;
        }
        {
            let mut upsert=tx.prepare_cached("INSERT INTO records(kind,id,position,value) VALUES(?1,?2,?3,?4) ON CONFLICT(kind,id) DO UPDATE SET position=excluded.position,value=excluded.value").map_err(error)?;
            let mut edits = patch.chapter_edits;
            for mut r in patch.upserts {
                if r.kind == "chapters" {
                    if let Some(edit) = edits.remove(&r.id) {
                        let raw: String = tx
                            .query_row(
                                "SELECT value FROM records WHERE kind='chapters' AND id=?1",
                                [&r.id],
                                |row| row.get(0),
                            )
                            .map_err(error)?;
                        let mut prior: Value = serde_json::from_str(&raw).map_err(error)?;
                        let Value::String(text) = prior["text"].take() else {
                            return Err("原稿无效".into());
                        };
                        r.value["text"] = Value::String(edit.apply(text)?);
                    }
                }
                upsert
                    .execute(params![r.kind, r.id, r.position, r.value.to_string()])
                    .map_err(error)?;
            }
            if !edits.is_empty() {
                return Err("章节变更缺少对应记录".into());
            }
        }
        for r in patch.deletes {
            if !KINDS.contains(&r.kind.as_str()) {
                return Err("记录无效".into());
            }
            tx.execute(
                "DELETE FROM records WHERE kind=?1 AND id=?2",
                params![r.kind, r.id],
            )
            .map_err(error)?;
        }
        // A confirmed chapter matching the saved local row needs no second IPC copy.
        if !patch.copy_shadow.is_empty() {
            let mut copy = tx
                .prepare_cached(
                    "INSERT OR REPLACE INTO records(kind,id,position,value)
                 SELECT 'cloud',?1,0,value FROM records WHERE kind=?2 AND id=?3",
                )
                .map_err(error)?;
            for key in &patch.copy_shadow {
                let (kind, id) = key.split_once('/').ok_or("无效的同步记录")?;
                if !matches!(kind, "chapters" | "versions")
                    || copy.execute(params![key, kind, id]).map_err(error)? != 1
                {
                    return Err("同步记录缺失".into());
                }
            }
        }
        tx.execute("INSERT INTO meta(key,value) VALUES('_revision',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[next.to_string()]).map_err(error)?;
        tx.commit().map_err(error)
    }
    fn backup(&mut self) -> Result<()> {
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        if self.backup_day == today || self.meta("id")?.is_none() {
            return Ok(());
        }
        let dir = self.dir.join("backups");
        fs::create_dir_all(&dir).map_err(error)?;
        let dest = dir.join(format!("{}.sqlite3", today));
        if !dest.exists() {
            let pending = dir.join(format!("{}.pending.sqlite3", today));
            self.conn.backup("main", &pending, None).map_err(error)?;
            fs::rename(pending, &dest).map_err(error)?;
        }
        self.backup_day = today;
        Ok(())
    }
    pub fn recovery(&self, state: &Value) -> Result<()> {
        let temp = self.dir.join("recovery.pending.json");
        let file = fs::File::create(&temp).map_err(error)?;
        serde_json::to_writer(&file, state).map_err(error)?;
        file.sync_all().map_err(error)?;
        fs::rename(temp, self.dir.join("recovery.json")).map_err(error)
    }
}
