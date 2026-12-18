#[path = "../src/storage.rs"]
mod storage;
use serde_json::{json, Map};
use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
use storage::{LocalStore, Patch, Record, Removed};
static SERIAL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn dir() -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../Tclear_/qa")
        .join(format!(
            "rust-store-{}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            SERIAL.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
    fs::create_dir_all(&dir).unwrap();
    dir
}
fn empty(revision: i64) -> Patch {
    Patch {
        revision,
        meta: Map::new(),
        upserts: vec![],
        deletes: vec![],
        shadow: Map::new(),
        copy_shadow: Vec::new(),
        chapter_edits: Default::default(),
    }
}
#[test]
fn migration_and_incremental_edits_preserve_legacy() {
    let dir = dir();
    let text = "长夜未尽。".repeat(200_000);
    let state = json!({"version":1,"id":"work","title":"旧作品","updatedAt":1,"prefs":{},"stats":{},"chapters":[{"id":"c","text":text,"title":"章"}],"people":[],"queue":[],"story":[{"id":"s","date":"2026-11-13","title":"标签"}],"boards":[],"maps":[],"trash":[],"versions":[]});
    let legacy = serde_json::to_vec(&json!({"revision":7,"state":state})).unwrap();
    fs::write(dir.join("workspace.json"), &legacy).unwrap();
    let mut store = LocalStore::open(&dir).unwrap();
    assert_eq!(store.load().unwrap()["state"], state);
    let mut patch = empty(7);
    patch.upserts.push(Record {
        kind: "chapters".into(),
        id: "c".into(),
        position: 0,
        value: json!({"id":"c","text":"修改后的正文","title":"章"}),
    });
    assert_eq!(store.save(patch).unwrap(), 8);
    drop(store);
    let reopened = LocalStore::open(&dir).unwrap();
    assert_eq!(
        reopened.load().unwrap()["state"]["chapters"][0]["text"],
        "修改后的正文"
    );
    assert_eq!(reopened.load().unwrap()["state"]["story"], state["story"]);
    assert_eq!(fs::read(dir.join("workspace.json")).unwrap(), legacy);
}
#[test]
fn stale_updates_and_bad_transactions_do_not_overwrite_work() {
    let dir = dir();
    let mut store = LocalStore::open(&dir).unwrap();
    let mut p = empty(0);
    p.meta.insert("id".into(), json!("work"));
    p.meta.insert("title".into(), json!("保留"));
    store.save(p).unwrap();
    let mut other = LocalStore::open(&dir).unwrap();
    store.save(empty(1)).unwrap();
    assert!(other.save(empty(1)).is_err());
    let mut invalid = empty(2);
    invalid.meta.insert("title".into(), json!("错误覆盖"));
    invalid.deletes.push(Removed {
        kind: "bad".into(),
        id: "x".into(),
    });
    assert!(store.save(invalid).is_err());
    assert_eq!(store.revision().unwrap(), 2);
    assert_eq!(store.load().unwrap()["state"]["title"], "保留");
}
#[test]
fn corrupted_legacy_is_kept() {
    let dir = dir();
    fs::write(dir.join("workspace.json"), b"{damaged").unwrap();
    assert!(LocalStore::open(&dir).is_err());
    assert_eq!(fs::read(dir.join("workspace.json")).unwrap(), b"{damaged");
}

#[test]
fn recovery_replaces_previous_copy() {
    let dir = dir();
    let store = LocalStore::open(&dir).unwrap();
    store.recovery(&json!({"text":"初稿"})).unwrap();
    store.recovery(&json!({"text":"新稿"})).unwrap();
    assert_eq!(
        serde_json::from_slice::<serde_json::Value>(&fs::read(dir.join("recovery.json")).unwrap())
            .unwrap()["text"],
        "新稿"
    );
}

#[test]
fn shadow_uses_saved_chapter_and_rolls_back_missing_references() {
    let folder = dir();
    let mut db = LocalStore::open(&folder).unwrap();
    let mut p = empty(0);
    p.meta.insert("id".into(), json!("test"));
    p.meta.insert("cloud".into(), json!({"revision":5}));
    p.upserts.push(Record {
        kind: "chapters".into(),
        id: "ch".into(),
        position: 0,
        value: json!({"id":"ch","text":"原稿"}),
    });
    p.copy_shadow.push("chapters/ch".into());
    db.save(p).unwrap();
    let mut update = empty(1);
    update.meta.insert("cloud".into(), json!({"revision":6}));
    update.copy_shadow.push("versions/missing".into());
    assert!(db.save(update).is_err());
    let reloaded = db.load().unwrap();
    assert_eq!(reloaded["state"]["cloud"]["revision"], 5);
    assert_eq!(
        reloaded["state"]["cloud"]["base"]["chapters/ch"]["text"],
        "原稿"
    );
}

#[test]
fn text_edits_respect_utf16_and_roll_back_bad_ranges() {
    let folder = dir();
    let mut store = LocalStore::open(&folder).unwrap();
    let mut first = empty(0);
    first.meta.insert("id".into(), json!("work"));
    first.upserts.push(Record {
        kind: "chapters".into(),
        id: "c".into(),
        position: 0,
        value: json!({"id":"c","text":"甲🌌乙"}),
    });
    store.save(first).unwrap();
    let change = |rev, from, to, insert: &str| {
        let mut p = empty(rev);
        p.upserts.push(Record {
            kind: "chapters".into(),
            id: "c".into(),
            position: 0,
            value: json!({"id":"c","title":"试稿"}),
        });
        p.chapter_edits.insert(
            "c".into(),
            serde_json::from_value(json!({"from":from,"to":to,"insert":insert})).unwrap(),
        );
        p
    };
    assert!(store.save(change(1, 1, 2, "删")).is_err());
    assert!(store.save(change(1, 0, 99, "错")).is_err());
    assert_eq!(store.revision().unwrap(), 1);
    store.save(change(1, 3, 4, "丙")).unwrap();
    store.save(change(2, 4, 4, "。")).unwrap();
    store.save(change(3, 1, 3, "🍂")).unwrap();
    drop(store);
    let loaded = LocalStore::open(&folder).unwrap().load().unwrap();
    assert_eq!(
        loaded["state"]["chapters"][0],
        json!({"id":"c","title":"试稿","text":"甲🍂丙。"})
    );
}
