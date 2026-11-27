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

func printJSON(_ result: HelperResult) {
    let encoder = JSONEncoder()
    if let data = try? encoder.encode(result), let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}

func isAccessibilityTrusted(prompt: Bool = false) -> Bool {
    let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
    let options = [key: prompt] as CFDictionary
    return AXIsProcessTrustedWithOptions(options)
}

func copyFileToPasteboard(path: String) -> Bool {
    let url = URL(fileURLWithPath: path)
    guard FileManager.default.fileExists(atPath: url.path) else {
        return false
    }
    let pasteboard = NSPasteboard.general
    pasteboard.clearContents()
    let written = pasteboard.writeObjects([url as NSURL])
    return written
}

func waitForModifiersReleased(maxWaitMs: Int = 550) {
    let start = DispatchTime.now()
    let maxNs = UInt64(maxWaitMs) * 1_000_000
    while true {
        let flags = CGEventSource.flagsState(.combinedSessionState)
        let interfering: CGEventFlags = [.maskShift, .maskAlternate, .maskControl]
        if flags.intersection(interfering).isEmpty {
            break
        }
        let elapsed = DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds
        if elapsed >= maxNs {
            break
        }
        usleep(15_000) // 15ms
    }
}

func sendCommandV() -> Bool {
    guard isAccessibilityTrusted(prompt: false) else {
        return false
    }
    waitForModifiersReleased(maxWaitMs: 550)
    // Short settle delay so the foreground app sees the updated clipboard and clean modifiers
    usleep(35_000)

    guard let source = CGEventSource(stateID: .privateState) else {
        return false
    }
    let keyV = CGKeyCode(kVK_ANSI_V)
    guard let keyDown = CGEvent(keyboardEventSource: source, virtualKey: keyV, keyDown: true),
          let keyUp = CGEvent(keyboardEventSource: source, virtualKey: keyV, keyDown: false) else {
        return false
    }

    keyDown.flags = .maskCommand
    keyUp.flags = .maskCommand

    keyDown.post(tap: .cgSessionEventTap)
    usleep(20_000)
    keyUp.post(tap: .cgSessionEventTap)
    return true
}

func inspectPasteboard() {
    let pb = NSPasteboard.general
    let types = (pb.types ?? []).map { $0.rawValue }
    let urls = (pb.readObjects(forClasses: [NSURL.self], options: nil) as? [URL])?.map { $0.path } ?? []
    let info: [String: Any] = [
        "types": types,
        "filePaths": urls
    ]
    if let data = try? JSONSerialization.data(withJSONObject: info, options: []),
       let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}

let args = CommandLine.arguments
if args.count < 2 {
    fputs("Usage: mac-helper <copy-file|paste|copy-and-paste|check-accessibility|prompt-accessibility|inspect-pasteboard> [path]\n", stderr)
    exit(1)
}

let command = args[1]

switch command {
case "check-accessibility":
    let trusted = isAccessibilityTrusted(prompt: false)
    printJSON(HelperResult(ok: true, copied: false, pasted: false, accessibility: trusted, reason: nil, filePath: nil))
    exit(0)

case "prompt-accessibility":
    let trusted = isAccessibilityTrusted(prompt: true)
    printJSON(HelperResult(ok: true, copied: false, pasted: false, accessibility: trusted, reason: nil, filePath: nil))
    exit(0)

case "inspect-pasteboard":
    inspectPasteboard()
    exit(0)

case "copy-file":
    guard args.count >= 3 else {
        printJSON(HelperResult(ok: false, copied: false, pasted: false, accessibility: isAccessibilityTrusted(prompt: false), reason: "MISSING_PATH", filePath: nil))
        exit(1)
    }
    let path = args[2]
    let ok = copyFileToPasteboard(path: path)
    let trusted = isAccessibilityTrusted(prompt: false)
    printJSON(HelperResult(ok: ok, copied: ok, pasted: false, accessibility: trusted, reason: ok ? nil : "COPY_FAILED", filePath: path))
    exit(ok ? 0 : 1)

case "paste":
    let trusted = isAccessibilityTrusted(prompt: false)
    if !trusted {
        printJSON(HelperResult(ok: false, copied: false, pasted: false, accessibility: false, reason: "NO_ACCESSIBILITY", filePath: nil))
        exit(0)
    }
    let ok = sendCommandV()
    printJSON(HelperResult(ok: ok, copied: false, pasted: ok, accessibility: true, reason: ok ? nil : "PASTE_FAILED", filePath: nil))
    exit(ok ? 0 : 1)

case "copy-and-paste":
    guard args.count >= 3 else {
        printJSON(HelperResult(ok: false, copied: false, pasted: false, accessibility: isAccessibilityTrusted(prompt: false), reason: "MISSING_PATH", filePath: nil))
        exit(1)
    }
    let path = args[2]
    let copied = copyFileToPasteboard(path: path)
    let trusted = isAccessibilityTrusted(prompt: false)
    if !copied {
        printJSON(HelperResult(ok: false, copied: false, pasted: false, accessibility: trusted, reason: "COPY_FAILED", filePath: path))
        exit(1)
    }
    if !trusted {
        printJSON(HelperResult(ok: true, copied: true, pasted: false, accessibility: false, reason: "NO_ACCESSIBILITY", filePath: path))
        exit(0)
    }
    let pasted = sendCommandV()
    printJSON(HelperResult(ok: pasted, copied: true, pasted: pasted, accessibility: true, reason: pasted ? nil : "PASTE_FAILED", filePath: path))
    exit(0)

default:
    printJSON(HelperResult(ok: false, copied: false, pasted: false, accessibility: isAccessibilityTrusted(prompt: false), reason: "UNKNOWN_COMMAND", filePath: nil))
    exit(1)
}
