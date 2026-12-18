# 五纸帖 · 自部署

[English](README.md)

一个部署包即可管理多个团队和多部作品。管理页默认使用英文，点击右上角的「简体中文」即可切换。

## 自己的电脑

完整解压，在 Windows 里双击 `Start.cmd`，保留启动窗口。首次缺少 Node.js 24 时，可按 Y 下载并校验便携版，无需管理员权限。管理页会自动打开，也可访问 [本机管理页](http://127.0.0.1:8787/admin)。

用同目录的 `admin.key` 登录。复制地址和协作码，在客户端「协作 → 云端」连接。本机地址只供这台电脑使用。朋友或手机从外网加入，请使用 HTTPS 域名。

## Linux 服务器

准备 Docker Compose v2，域名解析到这台服务器，开放 80 和 443 端口。进入解压目录后，把示例域名换成自己的域名。

```sh
sh deploy.sh note.example.com
```

打开 `https://note.example.com/admin`。管理码是 `.env` 中的 `QUINTERNION_ADMIN_TOKEN`。只把作品地址和协作码分享给共同作者。

## 团队与作品

亲友可以直接使用默认作品。在管理页点「团队」旁的加号新建团队，点「作品」旁的加号添加作品。标识用小写英文字母开头，可包含数字和短横线。

- `https://note.example.com/river` 进入 river 团队的默认作品。
- `https://note.example.com/river/winter` 进入同一团队的另一部作品。

每部作品有独立的协作码。在有原稿的设备上选择「上传」，其他人核对书名后选择「加入」。团队或作品可暂停、恢复。设备暂停 10 分钟，重启服务后解除。

## 备份与更新

在管理页选中作品，点「立即备份」。快照保存在服务端，含正文和图床。定期把数据目录、团队目录表和访问码另存到其他设备。

点「检查更新」单独查看服务端的改动。确认后自动备份并重启。更新失败可保留当前版本。

## 迁移与恢复

直接部署在服务端目录运行 `node backup.mjs`，容器部署使用 `docker compose exec -T sync node backup.mjs`。迁移时保留原始密钥、配置文件、`library.json` 和数据库快照。

先停止服务再恢复。直接部署示例中，按实际情况替换团队、作品和快照路径。默认团队与作品的标识分别为 `default` 和 `main`。

```sh
node restore.mjs river winter /path/to/snapshot.sqlite3
```

Docker 示例使用数据卷中的快照。

```sh
docker compose stop sync
docker compose run --rm --no-deps sync node restore.mjs river winter /var/lib/quinternion/teams/river/winter/backups/SNAPSHOT.sqlite3
docker compose up -d
```

恢复后，各设备先导出离线稿，再退出并重新加入作品。
