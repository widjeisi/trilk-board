# Trilk

**English** · [Русский](README.ru.md)

A collaborative whiteboard for drawing, geometric constructions and working through problems.

[User guide](docs/guide.md) · [macOS](#macos) · [Windows](#windows-11-x64) · [Technical overview](TECHNICAL_DESCRIPTION.md) ([PDF](docs/technical-description.pdf)) · [Testing](docs/testing.md)

Choose **English** or **Русский** on the sign-in screen or under **Settings → Interface language**.

## Running locally

Save the [project](https://github.com/widjeisi/trilk-board) in a folder where you can write files.

### macOS

1. Install [Node.js 24 with npm](https://nodejs.org/en/download) for macOS.
2. Open the project folder in Finder and double-click `Start Trilk.command`.
3. Wait for the launcher to install the dependencies and build the application. **Save the password shown in Terminal.** It appears only on the first run.
4. Enter the password in your browser. If a tab does not open automatically, go to [127.0.0.1:8787](http://127.0.0.1:8787).

Press `Control+C` in Terminal to stop the server. Open the same file to start it again.

If Finder reports that you do not have permission to run the file, open Terminal in the project folder and run the following command.

```sh
chmod +x "Start Trilk.command"
```

### Windows 11 x64

Install [Node.js 24 x64 with npm](https://nodejs.org/en/download) and open `Start Trilk.bat`. Save the password shown in the launcher window and enter it in your browser. Press `Ctrl+C` to stop the server. Open the same file to start it again.

[Windows setup, updates and troubleshooting](docs/windows.md)

### From the terminal

For a manual installation, use Node.js 24 and npm. Run these commands from the project root. Save the password printed by `npm run setup:local`.

```sh
npm ci
npm run setup:local
npm run db:local
npm run build
npm start
```

Open the address shown in the terminal and enter the password. For subsequent sessions, run `npm start`.

The local address works only on this computer. To connect from other devices, [deploy a shared server](TECHNICAL_DESCRIPTION.md#deployment).

## Development

After configuring access and setting up the database, run `npm run dev`. The development server uses port `5173` by default.

| Directory | Contents |
| --- | --- |
| [app/](app/) | React interface and HTTP handlers |
| [lib/](lib/) | Board model, geometry, rendering and synchronization |
| [worker/](worker/) | Cloudflare Worker and WebSocket transport |
| [db/](db/) and [drizzle/](drizzle/) | D1 schema and migrations |
| [tests/](tests/) | Client, server and UI tests |

Before upgrading, back up `.dev.vars` and `.wrangler/state/` outside the Git repository. They contain access settings, local boards and images.

## License

Trilk is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`), without warranty. Third-party code and fonts retain their [original licenses](THIRD_PARTY_NOTICES.txt).

**Source code** on the sign-in screen and in Settings opens the [Trilk repository](https://github.com/widjeisi/trilk-board).

If you run a modified version over a network, give users free access to its corresponding source and build scripts. To change the source link, set `TRILK_SOURCE_URL` before building.
