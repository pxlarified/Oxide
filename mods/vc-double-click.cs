using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;
using Point = System.Drawing.Point;

public static class VoiceClicks
{
    delegate IntPtr MouseProc(int code, IntPtr message, IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int type, MouseProc callback, IntPtr module, int thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

    static readonly MouseProc callback = HandleMouse;
    static int client;
    static string pending;
    static uint firstClick;
    static bool suppressUp;

    static string VoiceRow(Point point)
    {
        int owner;
        GetWindowThreadProcessId(WindowFromPoint(point), out owner);
        if (owner != client) return null;
        // Keep UI Automation off the hook thread. A stalled client must not stall mouse input.
        var lookup = Task.Run(() => VoiceRowId(
            AutomationElement.FromPoint(new System.Windows.Point(point.X, point.Y)), client));
        try { return lookup.Wait(100) ? lookup.Result : null; }
        catch (AggregateException) { return null; }
    }

    public static string VoiceRowId(AutomationElement item, int pid)
    {
        for (int depth = 0; item != null && depth < 8; depth++) {
            var info = item.Current;
            if (info.ProcessId != pid || info.ControlType == ControlType.Window ||
                info.ControlType == ControlType.Hyperlink) break;
            if (info.ControlType == ControlType.Button)
                return info.AutomationId == "sidebar-channel" ? String.Join(".", item.GetRuntimeId()) : null;
            item = TreeWalker.RawViewWalker.GetParent(item);
        }
        return null;
    }

    public static bool Suppress(string row, uint time)
    {
        bool first = row != null && (pending != row || time - firstClick > 500);
        pending = first ? row : null;
        firstClick = time;
        return first;
    }

    static IntPtr HandleMouse(int code, IntPtr message, IntPtr data)
    {
        const int down = 0x201, up = 0x202;
        if (code >= 0 && message.ToInt32() == down) {
            var point = (Point)Marshal.PtrToStructure(data, typeof(Point));
            suppressUp = Suppress(VoiceRow(point), (uint)Marshal.ReadInt32(data, 16));
            if (suppressUp) return new IntPtr(1);
        } else if (code >= 0 && message.ToInt32() == up && suppressUp) {
            suppressUp = false;
            return new IntPtr(1);
        }
        return CallNextHookEx(IntPtr.Zero, code, message, data);
    }

    public static void Run(int pid)
    {
        client = pid;
        SetProcessDPIAware();
        using (var process = Process.GetProcessById(pid))
        using (var timer = new Timer { Interval = 1000 }) {
            timer.Tick += delegate { if (process.HasExited) Application.ExitThread(); };
            timer.Start();
            IntPtr hook = SetWindowsHookEx(14, callback, GetModuleHandle(null), 0);
            if (hook == IntPtr.Zero) throw new InvalidOperationException("Cannot monitor Firebird clicks.");
            try { Application.Run(); }
            finally { UnhookWindowsHookEx(hook); }
        }
    }
}
