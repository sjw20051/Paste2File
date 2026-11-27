param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("copy-file", "copy-and-paste")]
  [string]$Action,

  [Parameter(Mandatory = $true)]
  [string]$FilePathBase64
)

$ErrorActionPreference = "Stop"

try {
  $pathBytes = [System.Convert]::FromBase64String($FilePathBase64)
  $filePath = [System.Text.Encoding]::UTF8.GetString($pathBytes)

  if (-not (Test-Path -LiteralPath $filePath)) {
    Write-Output (@{
      ok = $false
      copied = $false
      pasted = $false
      reason = "FILE_NOT_FOUND"
      filePath = $filePath
    } | ConvertTo-Json -Compress)
    exit 1
  }

  Add-Type -AssemblyName System.Windows.Forms
  $files = New-Object System.Collections.Specialized.StringCollection
  [void]$files.Add($filePath)
  [System.Windows.Forms.Clipboard]::SetFileDropList($files)

  if ($Action -eq "copy-file") {
    Write-Output (@{
      ok = $true
      copied = $true
      pasted = $false
      reason = $null
      filePath = $filePath
    } | ConvertTo-Json -Compress)
    exit 0
  }

  $nativeCode = @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class WinPasteHelper {
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int vKey);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    private const int VK_SHIFT = 0x10;
    private const int VK_LSHIFT = 0xA0;
    private const int VK_RSHIFT = 0xA1;
    private const int VK_MENU = 0x12;
    private const int VK_CONTROL = 0x11;
    private const ushort VK_V = 0x56;

    private const uint INPUT_KEYBOARD = 1;
    private const uint KEYEVENTF_KEYUP = 0x0002;

    [StructLayout(LayoutKind.Sequential)]
    private struct INPUT {
        public uint type;
        public INPUTUNION u;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct INPUTUNION {
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    private static bool IsKeyDown(int vk) {
        return (GetAsyncKeyState(vk) & 0x8000) != 0;
    }

    private static INPUT MakeKey(ushort vk, bool keyUp) {
        INPUT inp = new INPUT();
        inp.type = INPUT_KEYBOARD;
        inp.u.ki = new KEYBDINPUT {
            wVk = vk,
            wScan = 0,
            dwFlags = keyUp ? KEYEVENTF_KEYUP : 0,
            time = 0,
            dwExtraInfo = IntPtr.Zero
        };
        return inp;
    }

    public static void WaitAndSendCtrlV() {
        int waited = 0;
        while (waited < 550) {
            if (!IsKeyDown(VK_SHIFT) && !IsKeyDown(VK_LSHIFT) && !IsKeyDown(VK_RSHIFT) && !IsKeyDown(VK_MENU)) {
                break;
            }
            Thread.Sleep(15);
            waited += 15;
        }
        Thread.Sleep(45);

        INPUT[] inputs = new INPUT[] {
            MakeKey((ushort)VK_LSHIFT, true),
            MakeKey((ushort)VK_RSHIFT, true),
            MakeKey((ushort)VK_CONTROL, false),
            MakeKey(VK_V, false),
            MakeKey(VK_V, true),
            MakeKey((ushort)VK_CONTROL, true)
        };
        SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
    }
}
"@

  Add-Type -TypeDefinition $nativeCode -Language CSharp
  [WinPasteHelper]::WaitAndSendCtrlV()

  Write-Output (@{
    ok = $true
    copied = $true
    pasted = $true
    reason = $null
    filePath = $filePath
  } | ConvertTo-Json -Compress)
  exit 0
}
catch {
  Write-Output (@{
    ok = $false
    copied = $false
    pasted = $false
    reason = $_.Exception.Message
    filePath = $null
  } | ConvertTo-Json -Compress)
  exit 1
}
