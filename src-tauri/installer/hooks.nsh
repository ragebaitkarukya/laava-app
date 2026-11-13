; Hooks into the NSIS installer Tauri builds (tauri.conf.json: bundle.windows.nsis.installerHooks).

; After installing or updating: tell Windows that icons have changed. Windows keeps a shortcut's icon in its
; icon cache and does not look again when the app's own icon changes in an update, so the desktop shortcut went
; on showing the framework's old icon after AskLaava's real logo came in (owner, 2026-11-13).
; SHCNE_ASSOCCHANGED (0x08000000) makes Explorer redraw every icon from the app files themselves.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
