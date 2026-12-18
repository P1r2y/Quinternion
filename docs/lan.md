# Local network rooms · 局域网协作

## Join from Windows or Android

1. Connect both devices to the same private network. On the device with the manuscript, open **Collaborate → LAN**. If several addresses appear, choose the IPv4 address for that network.
2. Choose **Host a room → Copy invitation**. Send the entire invitation privately to the other writers. Anyone with it can read and change this book, including its history and trash.
3. On the other device, paste the invitation into **Join a room**, choose **Connect**, check the book title, then choose **Join**. Open the LAN status to see the writers or sync manually.

The host saves the shared manuscript on its device. Keep the host app open and in the foreground. If the connection drops, continue writing and the client will retry. Wait for pending changes to sync before leaving. After a guest restart, reopen the offline status and enter the same invitation to reconnect.

**Close room** ends that invitation. The host keeps the edited book. **Leave** on a guest restores the previous local book. Export a copy first to keep the shared draft, especially if the host has gone offline. A new room uses a different invitation.

## Windows 和 Android 操作相同

1. 两台设备接入同一个内网。在有原稿的设备打开「协作 → 局域网」。有多个地址时，选择当前网络的 IPv4 地址。
2. 点击「创建房间 → 复制邀请」。将完整邀请私下发给同伴。持有邀请的人可以读写当前作品，包括历史和回收内容。
3. 同伴将邀请粘贴到「加入房间」，点击「连接」，核对作品名后点击「加入」。点击顶部「局域网」可以查看成员或手动同步。

房主设备保存共同编辑的作品。请让房主应用保持打开并留在前台。短暂断网时可以继续写作，恢复连接后自动补传。退出前请等「待同步」消失。加入方重启应用后可点「离线 → 重新连接」，再次粘贴原邀请。

房主点击「关闭房间」或退出应用后，原邀请失效，合写稿留在房主设备。加入方点击「退出」会回到自己原来的本机作品。需要留存合写稿，或有未同步的内容时，请先点「导出副本」。重新开房会生成新邀请。

## Network and storage · 网络与存储

- Rooms use a private IPv4 address and a temporary TCP port. If a connection fails, check the selected adapter, guest Wi-Fi isolation, and the host’s firewall rules for the app on private networks.
- The app uses the shared revision and conflict model. Each connection uses fresh challenges and AES-GCM. Room codes stay in memory. Clipboard copies remain under your control.
- The image library needs a dedicated server. Local maps stay on each device. Pins sync for matching maps. Leave room for JSON metadata within the roughly 18 MiB transfer limit per message.
- 房间使用内网 IPv4 地址和临时 TCP 端口。连不上时请检查所选网卡、访客 Wi-Fi 隔离和房主设备对应用的专用网络防火墙设置。
- 局域网沿用原有版本合并和冲突历史。连接使用随机挑战和 AES-GCM。应用仅在内存保留房间码，复制后的邀请由系统剪贴板管理。
- 图床需使用独立服务端。地图底图各自保留，同一底图上的标记可同步。单条消息约有 18 MiB 的传输上限，包含 JSON 元数据。首次加入需要传输完整共享作品。
