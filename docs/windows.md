# Running Trilk on Windows

**English** · [Русский](windows.ru.md) · [Project overview](../README.md)

If you received a board link, open it in Edge or Chrome and enter the shared password. Install Trilk only if you want to run your own server.

## First run

1. Install [Node.js 24 x64 with npm](https://nodejs.org/en/download) for Windows 11 x64.
2. Save the [project](https://github.com/widjeisi/trilk-board) in a folder where you can write files.
3. Open `Start Trilk.bat` in the same folder as `package.json`. The launcher uses an internet connection to install dependencies.
4. **Save the password shown in the launcher window.** It appears only once.
5. In the browser, choose **English**, enter the password and select **Open board**. If a tab does not open automatically, go to [127.0.0.1:8787](http://127.0.0.1:8787).

Keep the launcher window open while you work. To stop the server, wait for **All changes saved** and press `Ctrl+C` in the launcher window. Open the same file to start the next session.

## Updating

Stop the server and back up the project folder. Save the new version in a separate folder. Before you start it, copy over `.dev.vars` for the access settings and `.wrangler/state/` for the boards and images. The launcher will reinstall the dependencies.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Windows cannot find Node.js or npm | Open a new Command Prompt window and check the installation with `node -v` and `npm -v`. |
| Port 8787 is in use | Open `cmd.exe` in the project folder, run `set TRILK_LOCAL_PORT=8790` and then `"Start Trilk.bat"`. Open [127.0.0.1:8790](http://127.0.0.1:8790). |
| The board is empty | Check which folder the server started from. Keep the original `board` parameter in the room URL even if the port has changed. |
| The launcher no longer shows a password | Use the password from the first run. The `.dev.vars` file stores only its hash. |
| A drawing tablet behaves like a mouse | Enable Windows Ink for the browser in the tablet driver. If the driver does not report the eraser button, press `E` to select the eraser. |

[Board controls](guide.md#controls) · [Test the installation](testing.md#build-and-launch)
