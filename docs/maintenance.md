# Maintaining Quinternion

For client and server interface changes, follow the [Quinternion design guide](design.zh-CN.md). Check the matching client components before adding a new visual pattern.

## Release one component

Each platform has its own version, signed feed and Git tag. The npm version identifies the shared tools and offline handbook. A platform change can ship without changing the npm version or the other native application.

| Component | Version files | Signed feed on main | Command | Release tag |
| --- | --- | --- | --- | --- |
| Windows | `Windows/Cargo.toml`, the application entry in `Windows/Cargo.lock`, `Windows/tauri.conf.json` | [Windows/update.json](../Windows/update.json) | `npm run release:windows` | `windows-vX.Y.Z` |
| Android | `Android/AndroidManifest.xml` | [Android/update.json](../Android/update.json) | `npm run release:android` | `android-vX.Y.Z` |
| Server | `server/version.json` | [server/update.json](../server/update.json) | `npm run release:server` | `server-vX.Y.Z` |

1. Start from a clean checkout. Choose the affected component. Keep version parts between 0 and 99. Android's version code is `(major * 10000 + minor * 100 + patch) * 100`. Shared editor changes reach each client when that client next ships. Test both platforms when changing the LAN protocol.
2. Add `<component>/versions/X.Y.Z/notes.json` using the directory spelling in the table. Include `version`, `date`, `en` and `zh-CN`. Describe changes to that component. Update its links and badges in both READMEs. The old combined records in [versions](../versions/) are frozen.
3. Run `npm ci` and `npm run check`. For desktop storage or network changes run `npm run test:storage` on Windows. Check narrow screens, English and Chinese, offline editing, joining by invitation, reconnection, conflicts and returning to the original book. Use temporary profiles and invented data.
4. On the signing machine run the command for the selected platform. The script verifies its native version, signs its own cumulative notes and asset metadata, archives the signed feed and checksums, and prepares `release/<component>/X.Y.Z/`. The feed has a 64 KiB limit. Keep the full notes in the version history. Signed versions are protected against overwrites.
5. Check the actual artifacts against `SHA256SUMS.txt`. Run the EXE in an isolated profile or verify the APK signature and install it on a test device. Test the extracted server package in a temporary directory and verify backups. Confirm the other feeds are unchanged. Keep binaries, test books and all private credentials out of Git.
6. Publish the tested assets under the platform tag. The Windows updater needs the EXE gzip file, the Android updater needs the signed APK and the server needs the compressed JSON bundle. Preserve their generated names. Include the other files in that platform’s release directory. Make downloads available before merging the matching feed into `main`. Each release can point to its own tested commit.
7. Verify the signed feed from a clean session. Update checks read the platform file on `main` directly, with the repository contents API as a fallback. The only release lookup is the selected asset download under its precise tag. Test cancellation, skip-version notes and installation after confirming the offer. The first split build is distributed manually.

The offline handbook is independent. To change its version, update `package.json`, the npm lock file and both widget guide headers. Run `npm run handbook` and check the four interactive examples.

The [per-user Windows installer](../Windows/installer/README.md) can be included with `pwsh -File scripts/release.ps1 -Component windows -MakeNsis <path-to-makensis.exe>`. This adds Setup to the checksum list. The Windows in-app updater continues to consume only the EXE gzip. When a release is a beta, put `"stage": "Beta"` in its notes and mark the matching GitHub release as a prerelease. Keep the three-part version and tag naming convention for compatibility with 0.9.9. A subsequent update must have a higher version number.

## Signing and recovery

Preserve `.local/android-release/` and `.local/release-signing/` on the release owner's Windows machine. Keep encrypted offline backups and test recovery before changing accounts or machines. A fork needs its own download and feed URLs, key pair and Android identity. Changing an existing trusted key requires a planned transition.

- **Windows** verifies the signed feed, download size, SHA-256 and executable before replacement. Close the app before restoring the adjacent `.previous-*` file to the original name.
- **Android** checks the package, version and signing certificate. The system asks for installation approval. Fix regressions with a higher version code. Export before uninstalling.
- **Server** backs up books before a confirmed upgrade. The launcher activates verified code after a successful start. To return to the shipped code, stop the service and move `data/updates/active.json` aside. Preserve databases and keys. Follow the [backup instructions](../server/README.md) for content recovery. Changes to the launcher, deployment files or base fonts require the standalone server ZIP. The code update also embeds both supplemental console fonts with their copyright and OFL notices. Verify those files in the ZIP and in the update bundle.
