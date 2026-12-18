using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Media;
using Point = System.Drawing.Point;

namespace Firebird
{
    // Phoenix does not expose its palette through UI Automation. Read solid margins
    // while a native settings page is visible, before placing any Firebird controls.
    sealed class Theme
    {
        [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
        [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr window, IntPtr dc);
        [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
        [DllImport("gdi32.dll")] static extern uint GetPixel(IntPtr dc, int x, int y);

        Color surface = Color.FromRgb(54, 55, 62);
        Color sidebar = Color.FromRgb(50, 51, 57);
        bool initialized;
        uint lastSample;

        readonly ResourceDictionary palette = new ResourceDictionary();

        public Theme(params FrameworkElement[] roots)
        {
            Apply();
            // HwndSource roots are outside Application.Windows. Attach the
            // palette directly so changes invalidate each view's resources.
            foreach (var root in roots) root.Resources.MergedDictionaries.Add(palette);
        }

        static Color Sample(IntPtr window, IntPtr dc, Point point, Color previous)
        {
            if (WindowFromPoint(point) != window) return previous;
            uint rgb = GetPixel(dc, point.X, point.Y);
            if (rgb == UInt32.MaxValue) return previous;
            return Color.FromRgb((byte)rgb, (byte)(rgb >> 8), (byte)(rgb >> 16));
        }

        static bool Light(Color color)
        {
            return color.R * 0.299 + color.G * 0.587 + color.B * 0.114 > 150;
        }

        public void Refresh(IntPtr window, Rect client, Layout layout)
        {
            uint now = (uint)Environment.TickCount;
            if (initialized && now - lastSample < 500) return;
            lastSample = now;
            var panel = layout.Content;
            var bar = layout.Sidebar;
            var dc = GetDC(IntPtr.Zero);
            if (dc == IntPtr.Zero) return;
            Color background, navigation;
            try {
                background = Sample(window, dc, new Point((int)(client.X + panel.Left + 6),
                    (int)(client.Y + panel.Top + 12)), surface);
                navigation = Sample(window, dc, new Point((int)(client.X + bar.Left + 1),
                    (int)(client.Y + bar.Top + 8)), sidebar);
            } finally {
                ReleaseDC(IntPtr.Zero, dc);
            }
            if (initialized && background == surface && navigation == sidebar) return;
            initialized = true;
            surface = background;
            sidebar = navigation;
            Apply();
        }

        void Set(string name, Color value)
        {
            palette[name] = new SolidColorBrush(value);
        }

        void Apply()
        {
            bool light = Light(surface);
            bool lightBar = Light(sidebar);
            Set("Surface", surface);
            Set("Primary", light ? Colors.Black : Colors.White);
            Set("Secondary", light ? Color.FromRgb(77, 79, 88) : Color.FromRgb(192, 193, 200));
            Set("TrackOff", light ? Color.FromArgb(6, 0, 0, 0) : Color.FromArgb(32, 0, 0, 0));
            Set("ThumbOff", light ? Color.FromRgb(98, 100, 110) : Colors.White);
            Set("Divider", light ? Color.FromArgb(24, 0, 0, 0) : Color.FromArgb(24, 255, 255, 255));
            Set("Sidebar", sidebar);
            Set("Label", lightBar ? Color.FromRgb(105, 107, 117) : Color.FromRgb(171, 172, 178));
            Set("SelectedLabel", lightBar ? Colors.Black : Colors.White);
            Set("Selected", lightBar ? Color.FromArgb(16, 0, 0, 0) : Color.FromArgb(20, 255, 255, 255));
            Set("Hover", lightBar ? Color.FromArgb(12, 0, 0, 0) : Color.FromArgb(12, 255, 255, 255));
            Set("Inactive", lightBar ? Color.FromArgb(72, 255, 255, 255) : Color.FromArgb(61, 0, 0, 0));
        }
    }
}
