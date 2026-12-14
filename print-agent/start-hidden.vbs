' Starts the Restaurant KOT print program without a window.
' Used by the Windows Startup entry that install-startup.cmd creates.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run "node """ & dir & "\agent.mjs""", 0, False
