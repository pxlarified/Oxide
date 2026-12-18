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
        readonly ResourceDictionary palette = new ResourceDictionary();

        public Theme(FrameworkElement page)
        {
            Apply();
            page.Resources.MergedDictionaries.Add(palette);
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

        public void Refresh(IntPtr window, Rect client, Rect panel)
        {
            var dc = GetDC(IntPtr.Zero);
            if (dc == IntPtr.Zero) return;
            try {
                var point = new Point((int)(client.X + panel.Left + 6), (int)(client.Y + panel.Top + 12));
                var background = Sample(window, dc, point, surface);
                if (background == surface) return;
                surface = background;
                Apply();
            } finally {
                ReleaseDC(IntPtr.Zero, dc);
            }
        }

        void Set(string name, Color value)
        {
            palette[name] = new SolidColorBrush(value);
        }

        void Apply()
        {
            bool light = Light(surface);
            Set("Surface", surface);
            Set("Primary", light ? Colors.Black : Colors.White);
            Set("Secondary", light ? Color.FromRgb(77, 79, 88) : Color.FromRgb(192, 193, 200));
            Set("TrackOff", light ? Color.FromArgb(6, 0, 0, 0) : Color.FromArgb(32, 0, 0, 0));
            Set("ThumbOff", light ? Color.FromRgb(98, 100, 110) : Colors.White);
            Set("Divider", light ? Color.FromArgb(24, 0, 0, 0) : Color.FromArgb(24, 255, 255, 255));
        }
    }
}
