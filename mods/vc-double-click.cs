using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Linq;
using Point = System.Drawing.Point;

namespace Firebird
{
    public sealed class VoiceClicks : Mod
    {
        delegate IntPtr MouseProc(int code, IntPtr message, IntPtr data);
        [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int type, MouseProc callback, IntPtr module, int thread);
        [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
        [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
        [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
        [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr window, ref Point point);
        [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string name);

        public override string Id { get { return "vc-double-click"; } }
        MouseProc callback;
        IntPtr hook;
        IntPtr window;
        IEnumerable<Channel> channels = new Channel[0];
        uint lastFrame;
        string pending;
        uint firstClick;
        bool suppressUp;

        public override void Render(Frame frame)
        {
            channels = frame.VoiceChannels;
            lastFrame = (uint)Environment.TickCount;
        }

        string VoiceRow(Point point)
        {
            // Never make cross-process accessibility calls from a mouse callback.
            if (WindowFromPoint(point) != window || !ScreenToClient(window, ref point) ||
                (uint)Environment.TickCount - lastFrame > 750) return null;
            foreach (var row in channels) {
                if (!row.Bounds.Contains(point.X, point.Y)) continue;
                if (row.Actions.Any(action => action.Contains(point.X, point.Y))) return null;
                return row.Label + "/" + row.Bounds.Top;
            }
            return null;
        }

        internal bool Suppress(string row, uint time)
        {
            bool first = row != null && (pending != row || time - firstClick > 500);
            pending = first ? row : null;
            firstClick = time;
            return first;
        }

        IntPtr HandleMouse(int code, IntPtr message, IntPtr data)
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

        public override void Start(Client client)
        {
            window = client.Window;
            callback = HandleMouse;
            hook = SetWindowsHookEx(14, callback, GetModuleHandle(null), 0);
            if (hook == IntPtr.Zero) throw new InvalidOperationException("Cannot monitor Firebird clicks.");
        }

        public override void Stop()
        {
            if (hook != IntPtr.Zero) UnhookWindowsHookEx(hook);
            hook = IntPtr.Zero;
            channels = new Channel[0];
            pending = null;
            suppressUp = false;
        }
    }
}
