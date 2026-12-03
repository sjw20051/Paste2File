import Foundation
import AppKit
import ApplicationServices
import Carbon.HIToolbox

struct HelperResult: Codable {
    let ok: Bool
    let copied: Bool
    let pasted: Bool
    let accessibility: Bool
    let reason: String?
    let filePath: String?
}

func emitResult(_ result: HelperResult) {
    if let data = try? JSONEncoder().encode(result), let json = String(data: data, encoding: .utf8) {
        print(json)
    }
}

func hasAccessibilityPermission() -> Bool {
    let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
    return AXIsProcessTrustedWithOptions([key: false] as CFDictionary)
}

func writeFileToPasteboard(path: String) -> Bool {
    let url = URL(fileURLWithPath: path)
    guard FileManager.default.fileExists(atPath: url.path) else {
        return false
    }
    let pasteboard = NSPasteboard.general
    pasteboard.clearContents()
    return pasteboard.writeObjects([url as NSURL])
}

// Wait for hotkey modifiers (Shift/Option/Ctrl) to release before posting Cmd+V
func waitUntilModifiersReleased(timeoutMs: Int = 550) {
    let start = DispatchTime.now()
    let limitNs = UInt64(timeoutMs) * 1_000_000
    let blocking: CGEventFlags = [.maskShift, .maskAlternate, .maskControl]

    while !CGEventSource.flagsState(.combinedSessionState).intersection(blocking).isEmpty {
        if DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds >= limitNs {
            break
        }
        usleep(15_000)
    }
}

func dispatchCommandV() -> Bool {
    guard hasAccessibilityPermission() else {
        return false
    }
    waitUntilModifiersReleased()
    usleep(35_000)

    guard let source = CGEventSource(stateID: .privateState),
          let keyDown = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: true),
          let keyUp = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(kVK_ANSI_V), keyDown: false) else {
        return false
    }

    keyDown.flags = .maskCommand
    keyUp.flags = .maskCommand
    keyDown.post(tap: .cgSessionEventTap)
    usleep(20_000)
    keyUp.post(tap: .cgSessionEventTap)
    return true
}

func dumpPasteboardInfo() {
    let pb = NSPasteboard.general
    let types = (pb.types ?? []).map { $0.rawValue }
    let filePaths = (pb.readObjects(forClasses: [NSURL.self], options: nil) as? [URL])?.map { $0.path } ?? []
    let payload: [String: Any] = ["types": types, "filePaths": filePaths]
    if let data = try? JSONSerialization.data(withJSONObject: payload),
       let json = String(data: data, encoding: .utf8) {
        print(json)
    }
}

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: mac-helper <copy-file|copy-and-paste|check-accessibility|inspect-pasteboard> [path]\n", stderr)
    exit(1)
}

switch args[1] {
case "check-accessibility":
    emitResult(HelperResult(ok: true, copied: false, pasted: false, accessibility: hasAccessibilityPermission(), reason: nil, filePath: nil))
    exit(0)

case "inspect-pasteboard":
    dumpPasteboardInfo()
    exit(0)

case "copy-file":
    guard args.count >= 3 else {
        emitResult(HelperResult(ok: false, copied: false, pasted: false, accessibility: hasAccessibilityPermission(), reason: "MISSING_PATH", filePath: nil))
        exit(1)
    }
    let path = args[2]
    let ok = writeFileToPasteboard(path: path)
    emitResult(HelperResult(ok: ok, copied: ok, pasted: false, accessibility: hasAccessibilityPermission(), reason: ok ? nil : "COPY_FAILED", filePath: path))
    exit(ok ? 0 : 1)

case "copy-and-paste":
    guard args.count >= 3 else {
        emitResult(HelperResult(ok: false, copied: false, pasted: false, accessibility: hasAccessibilityPermission(), reason: "MISSING_PATH", filePath: nil))
        exit(1)
    }
    let path = args[2]
    let copied = writeFileToPasteboard(path: path)
    let trusted = hasAccessibilityPermission()
    if !copied {
        emitResult(HelperResult(ok: false, copied: false, pasted: false, accessibility: trusted, reason: "COPY_FAILED", filePath: path))
        exit(1)
    }
    if !trusted {
        emitResult(HelperResult(ok: true, copied: true, pasted: false, accessibility: false, reason: "NO_ACCESSIBILITY", filePath: path))
        exit(0)
    }
    let pasted = dispatchCommandV()
    emitResult(HelperResult(ok: pasted, copied: true, pasted: pasted, accessibility: true, reason: pasted ? nil : "PASTE_FAILED", filePath: path))
    exit(0)

default:
    emitResult(HelperResult(ok: false, copied: false, pasted: false, accessibility: hasAccessibilityPermission(), reason: "UNKNOWN_COMMAND", filePath: nil))
    exit(1)
}
