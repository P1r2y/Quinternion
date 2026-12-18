# Build and test

Use Node.js 24 and npm. Run commands from the repository root.

```sh
npm ci
npm run check
```

This builds the shared interface and the offline widget handbook, then runs the Node tests. Output goes to `Tclear_/webdist/`, `Tclear_/phone-dist/` and `release/`.

The [Windows](../Windows/) and [Android](../Android/) clients use [shared editor sources](../Shared/). Their build commands select the native bridge and version for the requested platform. The offline handbook has its own version in the npm package.

## Windows x64

Install stable Rust for MSVC, Visual Studio C++ Build Tools, the Windows SDK, and WebView2. Use a Developer PowerShell session.

```powershell
npm run test:storage
npm run package
npm start
```

Rebuild after editing source. `npm start` reuses an existing EXE.

## Android

Use PowerShell 7 on Windows, JDK 17, Android SDK Platform 35, and Build Tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME`, then run `npm run android`.

The first build creates a signing identity in `.local/android-release/`. Keep it private. Later updates need the same signing key.

## Server

Run the [sync server](../server/README.md) with Node.js or Docker. Local writing works without a server.
