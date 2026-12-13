# Maintaining Quinternion

## Before a release

1. Use a clean checkout and the [build prerequisites](build.md). Run `npm ci`, `npm run check`, and `npm run test:storage`. Test both languages on a small screen.
2. Add `versions/X.Y.Z/notes.json` with `version`, `date`, `en`, and `zh-CN`. Update the version index and both README files. Use short notes about what changed for writers.
3. Set the release version in `package.json` and the npm lockfile. For desktop changes, update Cargo.toml, the application entry in Cargo.lock, and tauri.conf.json. For Android, update versionName and versionCode. For server changes, update `server/version.json`. Keep each version component between 0 and 99. The Android code is `(major * 10000 + minor * 100 + patch) * 100`.
4. Update the version line of both widget guides. Keep the four interactive examples valid.

## Build and sign

The release owner keeps two separate identities on a Windows signing machine. Preserve `.local/android-release/` and `.local/release-signing/`. Their protected values are tied to the Windows account. Test a secure recovery plan before changing machines. Never commit private keys or upload these folders.

```powershell
npm run release
```

The script builds one EXE, one APK, one bilingual handbook and one server ZIP. The app and admin page default to English and remember explicit language choices. It signs the manifest and writes `release/X.Y.Z/`. A fork must establish its own release endpoint and signing identity. The initialization command `pwsh -File scripts/sign-update.ps1 -Initialize` refuses to overwrite an existing identity. Changing a trusted public key requires a transition release.

For a targeted fix, use `npm run release -- -Component windows`, `android` or `server`. Unchanged components keep their previous signed download references. A shared UI change requires both client builds. Use a full release for a refreshed all-in-one ZIP.

## Publish

Test the extracted ZIP with new profiles and a temporary server. Check language switching, an offline edit, two writers on one book, separate book codes, backup and restore. Check that the signed checksum entries match the files.

Commit source, notes, the signed manifest, and checksums. Tag the tested commit `vX.Y.Z`. Publish every file from `release/X.Y.Z/` together in one GitHub Release. Preserve historical tags and assets. Verify the latest manifest and the download links from a clean session.

## Updates and recovery

Updates are optional. The app shows changes since the installed version and fetches only the selected component. Each update contains a complete replacement, so intermediate versions can be skipped.

- **Windows** verifies the signed manifest and compressed executable before replacing the local file. If needed, close the app and restore the adjacent `.previous-*` file under the original EXE name.
- **Android** checks the package ID, version and signing certificate. Android asks for install approval. For regressions, ship a corrected APK with a higher version code. Export before uninstalling.
- **Server** snapshots all books before a confirmed upgrade. The launcher verifies the package, activates it after startup, and falls back if startup fails. To return to the shipped code, stop the service and move `data/updates/active.json` aside. Preserve data and keys. For content recovery see [server backups](../server/README.md).

The launcher, deployment files and fonts are outside the code-only update. Ship a full server ZIP for changes to these files. Keep schema changes backward compatible or document a tested data migration before publishing.
