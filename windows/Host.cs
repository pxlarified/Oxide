using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace Oxide
{
    sealed class Pane : IDisposable
    {
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after,
            int left, int top, int width, int height, uint flags);
        readonly HwndSource source;
        readonly IntPtr owner;
        Rect placed = Rect.Empty;
        [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref System.Drawing.Point point);
        public IntPtr Handle { get { return source.Handle; } }

        public Pane(IntPtr parent, FrameworkElement content, bool decoration = false)
        {
            owner = parent;
            // Phoenix's GPU swap chain paints over child HWNDs. Owned popups follow
            // its stacking order and minimize with the client.
            var options = new HwndSourceParameters("Oxide") {
                ParentWindow = parent, WindowStyle = unchecked((int)0x80000000), // WS_POPUP
                ExtendedWindowStyle = 0x80 | (decoration ? 0x08000020 : 0),
                UsesPerPixelOpacity = decoration,
                Width = 1, Height = 1
            };
            source = new HwndSource(options) { RootVisual = content };
        }

        public void Place(Rect bounds)
        {
            var point = new System.Drawing.Point((int)bounds.X, (int)bounds.Y);
            if (!ClientToScreen(owner, ref point)) return;
            var screen = new Rect(point.X, point.Y, bounds.Width, bounds.Height);
            if (screen == placed) return;
            const uint keepFocusAndOrder = 0x14, showWindow = 0x40;
            if (SetWindowPos(source.Handle, IntPtr.Zero, point.X, point.Y,
                (int)bounds.Width, (int)bounds.Height, keepFocusAndOrder | showWindow)) placed = screen;
        }

        public void SetIcon(string icon, string label)
        {
            var glyph = (TextBlock)source.RootVisual;
            if (glyph.Text == icon) return;
            glyph.Text = icon;
            AutomationProperties.SetName(glyph, label);
        }

        public void Dispose()
        {
            if (source.IsDisposed) return;
            source.RootVisual = null;
            source.Dispose();
        }
    }

    // Phoenix uses the same viewport on every page, including an empty
    // section. Measure it once per dialog size and reuse it on tab changes.
    sealed class SettingsView
    {
        static readonly PropertyCondition title = new PropertyCondition(
            AutomationElement.AutomationIdProperty, "settings-page-title");
        static readonly PropertyCondition panel = new PropertyCondition(
            AutomationElement.AutomationIdProperty, "user-settings-content");
        static readonly PropertyCondition panes = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Pane);
        Rect viewport = Rect.Empty;
        Rect lastAnchor;
        Size lastSize;

        public void Reset()
        {
            viewport = Rect.Empty;
        }

        static Rect Measure(AutomationElement root, Rect anchor, bool oxide)
        {
            if (!oxide) {
                var native = root.FindFirst(TreeScope.Descendants, panel);
                return native == null ? Rect.Empty : native.Cached.BoundingRectangle;
            }
            // The empty renderer has an unnamed Pane below the breadcrumb.
            var closest = Rect.Empty;
            foreach (AutomationElement candidate in root.FindAll(TreeScope.Descendants, panes)) {
                var box = candidate.Cached.BoundingRectangle;
                if (box.IsEmpty || box.Top <= anchor.Bottom || box.Left > anchor.Left ||
                    box.Right <= anchor.Right || box.Height < 100) continue;
                if (closest.IsEmpty || box.Top < closest.Top) closest = box;
            }
            return closest;
        }

        public void Read(AutomationElement root, Rect client, Layout layout)
        {
            // AccessKit replaces nodes during navigation. Read name and bounds
            // together and only retain geometry between snapshots.
            var request = new CacheRequest { AutomationElementMode = AutomationElementMode.None };
            request.Add(AutomationElement.NameProperty);
            request.Add(AutomationElement.BoundingRectangleProperty);
            using (request.Activate()) {
                var heading = root.FindFirst(TreeScope.Descendants, title);
                if (heading == null) {
                    Reset();
                    return;
                }
                layout.InSettings = true;
                var anchor = heading.Cached.BoundingRectangle;
                if (anchor.IsEmpty) return;
                bool oxide = heading.Cached.Name == "Oxide";
                if (viewport.IsEmpty || lastSize != client.Size || lastAnchor != anchor) {
                    viewport = Measure(root, anchor, oxide);
                    viewport.Intersect(client);
                    if (!viewport.IsEmpty) viewport.Offset(-client.X, -client.Y);
                    lastSize = client.Size;
                    lastAnchor = anchor;
                }
                if (oxide) layout.Content = viewport;
            }
        }
    }

    sealed class Layout
    {
        public bool InSettings;
        public Rect Content = Rect.Empty;
        public readonly List<Member> Members = new List<Member>();
        public readonly List<Channel> Channels = new List<Channel>();

        // Phoenix can expose the current voice channel as a link.
        static readonly OrCondition clickable = new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Hyperlink));
        static readonly System.Windows.Automation.Condition targets = new OrCondition(
            new AndCondition(new PropertyCondition(AutomationElement.AutomationIdProperty, "sidebar-channel"), clickable),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "member-list-aside"),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "member-list-scroller"),
            new PropertyCondition(AutomationElement.NameProperty, "Members"));

        static Rect Relative(AutomationElement element, Rect client)
        {
            var rect = element.Cached.BoundingRectangle;
            rect.Intersect(client);
            if (!rect.IsEmpty) rect.Offset(-client.X, -client.Y);
            return rect;
        }

        public static Layout Read(IntPtr window, Rect client, SettingsView settings, bool members, Regex voiceLabel)
        {
            var layout = new Layout();
            var root = AutomationElement.FromHandle(window);
            settings.Read(root, client, layout);
            if (layout.InSettings || !members) return layout;

            AutomationElement list = null;
            // Fetch properties with the search instead of querying every sidebar link separately.
            var snapshot = new CacheRequest();
            snapshot.Add(AutomationElement.AutomationIdProperty);
            snapshot.Add(AutomationElement.BoundingRectangleProperty);
            snapshot.Add(AutomationElement.IsOffscreenProperty);
            snapshot.Add(AutomationElement.NameProperty);
            using (snapshot.Activate()) {
                foreach (AutomationElement item in root.FindAll(TreeScope.Descendants, targets)) {
                    var info = item.Cached;
                    var bounds = Relative(item, client);
                    if (bounds.IsEmpty || info.IsOffscreen) continue;
                    if (info.AutomationId == "sidebar-channel") {
                        if (voiceLabel == null || String.IsNullOrEmpty(info.Name)) continue;
                        var match = voiceLabel.Match(info.Name);
                        if (!match.Success) continue;
                        var actions = item.FindAll(TreeScope.Descendants, clickable);
                        layout.Channels.Add(new Channel {
                            Bounds = bounds, Label = match.Value,
                            Actions = actions.Cast<AutomationElement>().Select(a => Relative(a, client)).ToArray()
                        });
                    } else if (info.AutomationId.StartsWith("member-list-") ||
                            (info.Name == "Members" && bounds.Height > 100)) list = item;
                }
            }
            if (list == null) return layout;
            var request = new CacheRequest { AutomationElementMode = AutomationElementMode.None };
            request.Add(AutomationElement.BoundingRectangleProperty);
            request.Add(AutomationElement.NameProperty);
            request.Add(AutomationElement.IsOffscreenProperty);
            using (request.Activate()) {
                var rows = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.ListItem);
                foreach (AutomationElement item in list.FindAll(TreeScope.Descendants, rows)) {
                    var info = item.Cached;
                    var bounds = info.BoundingRectangle;
                    if (info.IsOffscreen || bounds.Width < 100 || bounds.Height < 20 || bounds.Height > 120 ||
                        !client.Contains(bounds) || String.IsNullOrEmpty(info.Name)) continue;
                    bounds.Offset(-client.X, -client.Y);
                    layout.Members.Add(new Member { Label = info.Name, Bounds = bounds });
                }
            }
            return layout;
        }
    }

    sealed class Host : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)] struct Box { public int left, top, right, bottom; }
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Box rect);
        [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref System.Drawing.Point point);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, int key, int data);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, int type, IntPtr icon);
        const uint WM_SETICON = 0x0080;

        readonly System.Drawing.Icon smallIcon;
        readonly System.Drawing.Icon largeIcon;
        readonly Client client = new Client();
        readonly SettingsView view = new SettingsView();
        readonly Settings settings;
        readonly Theme theme;
        readonly Process process;
        readonly List<Mod> mods = new List<Mod>();
        readonly HashSet<Mod> running = new HashSet<Mod>();
        readonly Dictionary<Rect, Pane> decorations = new Dictionary<Rect, Pane>();
        readonly HashSet<Rect> visible = new HashSet<Rect>();
        readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
        Pane page;
        bool reading;
        bool relaunch;

        Host()
        {
            settings = new Settings();
            theme = new Theme(settings.Page);
            settings.Page.PreviewKeyDown += (sender, e) => {
                if (e.Key != Key.Escape) return;
                e.Handled = true;
                SetForegroundWindow(client.Window);
                PostMessage(client.Window, 0x100, 0x1B, 0x00010001); // WM_KEYDOWN, Escape
                PostMessage(client.Window, 0x101, 0x1B, unchecked((int)0xC0010001));
            };
            settings.Changed += Restart;
            settings.RestartRequested += RestartClient;
            foreach (Type type in Assembly.GetExecutingAssembly().GetTypes().Where(t => t.IsSubclassOf(typeof(Mod)) && !t.IsAbstract)) {
                var mod = (Mod)Activator.CreateInstance(type);
                mod.Preferences = settings.Preferences;
                mods.Add(mod);
            }
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            string icon = Path.Combine(dir, "app.ico");
            smallIcon = new System.Drawing.Icon(icon, 16, 16);
            largeIcon = new System.Drawing.Icon(icon, 32, 32);
            process = Process.Start(new ProcessStartInfo(Path.Combine(dir, "DiscordDevelopment.exe")) {
                WorkingDirectory = dir, UseShellExecute = false
            });
            client.ProcessId = process.Id;
            timer.Tick += Tick;
            timer.Start();
        }

        async void RestartClient()
        {
            if (!timer.IsEnabled) return;
            timer.Stop();
            settings.Page.IsEnabled = false;
            try {
                process.CloseMainWindow();
                // Closing the window can leave Phoenix running in the tray.
                if (!await Task.Run(() => process.WaitForExit(3000))) {
                    process.Kill();
                    await Task.Run(() => process.WaitForExit());
                }
            } catch (Exception error) {
                if (!process.HasExited) {
                    settings.ShowError("Could not restart Discord Oxide. " + error.Message);
                    settings.Page.IsEnabled = true;
                    timer.Start();
                    return;
                }
            }
            relaunch = true;
            Application.Current.Shutdown();
        }

        void Restart(string id)
        {
            foreach (var mod in mods.Where(m => m.Id == id)) {
                Stop(mod);
                if (!(bool)settings.Preferences[id]) continue;
                running.Add(mod);
                try { mod.Start(client); }
                catch (Exception error) {
                    Stop(mod);
                    settings.ShowError(mod.Id + " failed to start. " + error.Message);
                }
            }
        }

        void Stop(Mod mod)
        {
            if (!running.Remove(mod)) return;
            try { mod.Stop(); }
            catch (Exception error) { settings.ShowError(mod.Id + " failed to stop. " + error.Message); }
        }

        void ClosePage()
        {
            if (page != null) page.Dispose();
            page = null;
        }

        void Clear()
        {
            view.Reset();
            ClosePage();
            foreach (var pane in decorations.Values) pane.Dispose();
            decorations.Clear();
        }

        void ShowLayout(Layout layout, Rect bounds)
        {
            var content = layout.Content;
            if (bounds.Width < 420 || bounds.Height < 260) { Clear(); return; }
            if (content.IsEmpty) {
                ClosePage();
            } else {
                if (page == null) {
                    theme.Refresh(client.Window, bounds, content);
                    page = new Pane(client.Window, settings.Page);
                }
                page.Place(content);
            }

            visible.Clear();
            var frame = new Frame {
                Members = layout.Members, VoiceChannels = layout.Channels, Decorate = Decorate
            };
            foreach (var mod in mods) {
                if (!running.Contains(mod)) continue;
                try { mod.Render(frame); }
                catch (Exception error) {
                    Stop(mod);
                    settings.ShowError(mod.Id + " stopped. " + error.Message);
                }
            }
            foreach (var rect in decorations.Keys.Where(r => !visible.Contains(r)).ToList()) {
                decorations[rect].Dispose();
                decorations.Remove(rect);
            }
        }

        void Decorate(Rect bounds, string icon, string label)
        {
            visible.Add(bounds);
            Pane pane;
            if (decorations.TryGetValue(bounds, out pane)) {
                pane.Place(bounds);
                pane.SetIcon(icon, label);
                return;
            }
            var glyph = new TextBlock {
                Text = icon, FontFamily = new FontFamily("Segoe MDL2 Assets"), FontSize = 14,
                TextAlignment = TextAlignment.Center,
                Foreground = new SolidColorBrush(Color.FromRgb(68, 206, 137)), IsHitTestVisible = false
            };
            AutomationProperties.SetName(glyph, label);
            pane = new Pane(client.Window, glyph, true);
            pane.Place(bounds);
            decorations.Add(bounds, pane);
        }

        async void Tick(object sender, EventArgs args)
        {
            if (process.HasExited) { Application.Current.Shutdown(); return; }
            if (reading) return;
            process.Refresh();
            IntPtr window = process.MainWindowHandle;
            if (window == IntPtr.Zero || IsIconic(window) || !IsWindowVisible(window)) return;
            if (client.Window != window) {
                Clear();
                client.Window = window;
                // Phoenix owns the taskbar window and can recreate it after launch.
                PostMessage(window, WM_SETICON, 0, smallIcon.Handle);
                PostMessage(window, WM_SETICON, 1, largeIcon.Handle);
                foreach (var mod in mods) Restart(mod.Id);
            }
            var active = GetForegroundWindow();
            if (window != active && (page == null || active != page.Handle)) return;
            Box box;
            var origin = new System.Drawing.Point();
            if (!GetClientRect(window, out box) || !ClientToScreen(window, ref origin)) return;
            var bounds = new Rect(origin.X, origin.Y, box.right, box.bottom);
            bool members = running.Count > 0;
            reading = true;
            try {
                var layout = await Task.Run(() => Layout.Read(window, bounds, view, members, settings.VoiceLabel));
                if (!timer.IsEnabled || process.HasExited) return;
                timer.Interval = TimeSpan.FromMilliseconds(layout.InSettings ? 24 : 200);
                ShowLayout(layout, bounds);
            } catch (ElementNotAvailableException) {
                view.Reset();
                ClosePage();
            } catch (COMException) {
                view.Reset();
                ClosePage();
            } finally { reading = false; }
        }

        public void Dispose()
        {
            timer.Stop();
            foreach (var mod in mods) Stop(mod);
            Clear();
            process.Dispose();
            smallIcon.Dispose();
            largeIcon.Dispose();
        }

        [STAThread]
        static void Main()
        {
            try {
                bool first;
                using (var single = new Mutex(true, "Local\\DiscordOxide", out first)) {
                    if (!first) return;
                    var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
                    using (var host = new Host()) {
                        app.Startup += delegate { OxideUpdate.Check(); };
                        app.Run();
                        if (!host.relaunch) return;
                    }
                }
                // Release the single-instance mutex before startup applies pending patches.
                Process.Start(Assembly.GetExecutingAssembly().Location);
            } catch (Exception e) {
                MessageBox.Show(e.GetBaseException().Message, "Discord Oxide");
            }
        }
    }
}
