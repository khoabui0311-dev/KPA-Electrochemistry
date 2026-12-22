KPA Electrochemistry @VERSION@ - test version for Windows 10/11 (64-bit)

This is a candidate for testing by the owner. It is not a release and has not been checked against real instrument data.
Do not pass it on.

Start:  extract the whole zip file, then double-click "KPA Electrochemistry.cmd". Your browser opens the app.
        Python and Node do not need to be installed. No internet is used.
        Windows may warn that the file comes from an unknown publisher: it is not signed.
Stop:   press Quit in the app, or close the black window.
Remove: delete the folder. Nothing else is stored on the computer; projects are saved in your download folder.

The folder "runtime" is Python @PYTHON@ for Windows from nuget.org (licence: runtime\LICENSE.txt), with the parts removed
that the app does not use. BUILD.json lists the source commit and the SHA-256 of every file.
