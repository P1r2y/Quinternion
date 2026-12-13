# Contributing

Please read the [code of conduct](CODE_OF_CONDUCT.md).

## Report a bug

[Open an issue](https://github.com/P1r2y/Quinternion/issues/new) with your platform, app version, steps, and expected and actual results. For sync issues, include the server version and the order of edits on each device.

Use invented text. Remove names, addresses, connection codes, and personal files.

## Send a change

1. Start from `main` and keep the change focused.
2. Add a regression test or describe how to verify the fix.
3. Run the checks below. Include results and any untested platforms in your pull request.

```sh
npm ci
npm run check
```

For storage changes, also run `npm run test:storage` on [Windows](docs/build.md). For interface changes, check narrow panes, dark mode, and keyboard or touch input.

Keep generated builds, private maps, signing keys, and live databases out of commits. Submit only work you can share under the [MIT license](LICENSE).
