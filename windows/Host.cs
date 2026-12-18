using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Markup;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace Firebird
{
    sealed class Pane : IDisposable
    {
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after,
            int left, int top, int width, int height, uint flags);
        readonly HwndSource source;
        readonly IntPtr owner;
        [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref System.Drawing.Point point);
        public IntPtr Handle { get { return source.Handle; } }

        public Pane(IntPtr parent, FrameworkElement content, bool decoration = false)
        {
            owner = parent;
            // Phoenix's GPU swap chain paints over child HWNDs. Owned popups follow
            // its stacking order and minimize with the client.
            var options = new HwndSourceParameters("Firebird") {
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
            if (ClientToScreen(owner, ref point))
                SetWindowPos(source.Handle, IntPtr.Zero, point.X, point.Y,
                    (int)bounds.Width, (int)bounds.Height, 0x54); // Keep z order and focus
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

    sealed class Layout
    {
        public Rect Sidebar = Rect.Empty;
        public Rect Tab = Rect.Empty;
        public Rect Selected = Rect.Empty;
        public Rect Subsections = Rect.Empty;
        public Rect Heading = Rect.Empty;
        public string Title;
        public Rect Content = Rect.Empty;
        public readonly List<Member> Members = new List<Member>();
        public readonly List<Channel> Channels = new List<Channel>();

        static readonly System.Windows.Automation.Condition targets = new OrCondition(
            new PropertyCondition(AutomationElement.AutomationIdProperty, "user-settings-content"),
            new AndCondition(new PropertyCondition(AutomationElement.AutomationIdProperty, "sidebar-channel"),
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button)),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "settings-page-title"),
            new PropertyCondition(AutomationElement.NameProperty, "Settings pages"),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "member-list-aside"),
            new PropertyCondition(AutomationElement.AutomationIdProperty, "member-list-scroller"),
            new PropertyCondition(AutomationElement.NameProperty, "Members"));

        static Rect Relative(AutomationElement element, Rect client)
        {
            var rect = element.Current.BoundingRectangle;
            rect.Intersect(client);
            if (!rect.IsEmpty) rect.Offset(-client.X, -client.Y);
            return rect;
        }

        public static Layout Read(IntPtr window, Rect client, bool members)
        {
            var layout = new Layout();
            var root = AutomationElement.FromHandle(window);
            AutomationElement list = null;
            AutomationElement sidebar = null;
            Rect title = Rect.Empty;
            foreach (AutomationElement item in root.FindAll(TreeScope.Descendants, targets)) {
                var info = item.Current;
                if (info.AutomationId == "settings-page-title") {
                    layout.Title = info.Name;
                    title = Relative(item, client);
                    continue;
                }
                var bounds = Relative(item, client);
                if (bounds.IsEmpty || info.IsOffscreen) continue;
                if (info.AutomationId == "user-settings-content") layout.Content = bounds;
                else if (info.AutomationId == "sidebar-channel") {
                    var actions = item.FindAll(TreeScope.Descendants,
                        new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
                    layout.Channels.Add(new Channel {
                        Bounds = bounds, Label = info.Name,
                        Actions = actions.Cast<AutomationElement>().Select(a => Relative(a, client)).ToArray()
                    });
                }
                else if (info.AutomationId.StartsWith("member-list-") ||
                        (info.Name == "Members" && bounds.Height > 100)) list = item;
                else if (info.Name == "Settings pages" && bounds.Width > 100 && bounds.Height > layout.Sidebar.Height) {
                    sidebar = item;
                    layout.Sidebar = bounds;
                }
            }
            if (!layout.Content.IsEmpty) {
                // Phoenix reports a 1x1 anchor at the left centre of its settings
                // title. Leave the native close button and divider unobstructed.
                var panel = layout.Content;
                if (!title.IsEmpty && panel.Width > 100 && title.Top < panel.Top) {
                    double halfHeight = panel.Top - title.Top;
                    layout.Heading = new Rect(title.Left, title.Top - halfHeight * 0.75,
                        Math.Max(0, panel.Right - title.Left - 2 * halfHeight), halfHeight * 1.5);
                }
                layout.ReadNavigation(sidebar ?? root, client);
                return layout;
            }
            if (!members || list == null) return layout;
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

        void ReadNavigation(AutomationElement sidebar, Rect client)
        {
            var tab = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem);
            var nitro = sidebar.FindFirst(TreeScope.Descendants,
                new AndCondition(tab, new PropertyCondition(AutomationElement.NameProperty, "Nitro")));
            if (nitro != null) {
                var bounds = nitro.Current.BoundingRectangle;
                if (!bounds.IsEmpty) {
                    bounds.Offset(-client.Left, -client.Top);
                    double scale = bounds.Height / 40;
                    // The native section heading starts 26 px above Nitro. Use
                    // only the empty space before it, including at non-default zoom.
                    var row = new Rect(bounds.Left, bounds.Top - 55 * scale, bounds.Width, 28 * scale);
                    if (Sidebar.IsEmpty)
                        Sidebar = new Rect(bounds.Left, Content.Top + 85 * scale,
                            bounds.Width, Math.Max(0, Content.Height - 85 * scale));
                    if (Sidebar.Contains(row)) Tab = row;
                }
            }
            if (String.IsNullOrEmpty(Title)) return;
            var name = new PropertyCondition(AutomationElement.NameProperty, Title);
            var active = sidebar.FindFirst(TreeScope.Descendants, new AndCondition(tab, name,
                new PropertyCondition(SelectionItemPattern.IsSelectedProperty, true)));
            if (active == null) return;
            var selection = Relative(active, client);
            if (Sidebar.Contains(selection)) Selected = selection;

            // Phoenix puts a vertical marker beside the active subpage, inside
            // a separate group with the same accessible name as the tab.
            var group = sidebar.FindFirst(TreeScope.Descendants, new AndCondition(name,
                new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Group)));
            if (group == null) return;
            var links = Relative(group, client);
            if (links.IsEmpty || Math.Abs(links.Width - selection.Width) > 1) return;
            double unit = links.Width / 220;
            Subsections = new Rect(links.Left + 18 * unit, links.Top, 4 * unit, links.Height);
            Subsections.Intersect(Sidebar);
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

        readonly Client client = new Client();
        readonly Settings settings;
        readonly Theme theme;
        readonly Process process;
        readonly List<Mod> mods = new List<Mod>();
        readonly HashSet<Mod> running = new HashSet<Mod>();
        readonly Dictionary<Rect, Pane> decorations = new Dictionary<Rect, Pane>();
        readonly HashSet<Rect> visible = new HashSet<Rect>();
        readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
        Pane tab, page, header, inactive, marker;
        readonly ToggleButton button;
        readonly TextBlock caption = new TextBlock {
            Text = "Firebird", FontFamily = new FontFamily("Segoe UI"), FontSize = 16,
            FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center
        };
        readonly Border headerBackground;
        readonly DockPanel inactiveRow = new DockPanel();
        readonly TextBlock inactiveLabel = new TextBlock {
            FontFamily = new FontFamily("Segoe UI"), FontSize = 16,
            VerticalAlignment = VerticalAlignment.Center, TextTrimming = TextTrimming.CharacterEllipsis
        };
        readonly Border guideline = new Border();
        bool reading;
        bool focused;
        string title;
        Rect content;

        Host()
        {
            settings = new Settings();
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("windows/Tab.xaml"))
                button = (ToggleButton)XamlReader.Load(stream);
            headerBackground = new Border { Child = caption };
            headerBackground.SetResourceReference(Border.BackgroundProperty, "Surface");
            caption.SetResourceReference(TextBlock.ForegroundProperty, "Primary");
            // Keep the Phoenix glyph visible. Only the background and caption
            // need replacing. Both overlays pass clicks through to Discord.
            var icon = new Border { Width = 40, BorderThickness = new Thickness(10) };
            icon.SetResourceReference(Border.BorderBrushProperty, "Sidebar");
            icon.SetResourceReference(Border.BackgroundProperty, "Inactive");
            var label = new Border { Child = inactiveLabel };
            label.SetResourceReference(Border.BackgroundProperty, "Sidebar");
            inactiveLabel.SetResourceReference(TextBlock.ForegroundProperty, "Label");
            inactiveRow.Children.Add(icon);
            inactiveRow.Children.Add(label);
            guideline.SetResourceReference(Border.BackgroundProperty, "Sidebar");
            theme = new Theme(settings.Page, button, headerBackground, inactiveRow, guideline);
            button.Checked += delegate {
                focused = true;
                page = new Pane(client.Window, settings.Page);
                page.Place(content);
                settings.Page.MoveFocus(new TraversalRequest(FocusNavigationDirection.First));
            };
            button.Unchecked += delegate { if (page != null) ClosePage(); };
            button.PreviewKeyDown += (sender, e) => { if (e.Key == Key.Escape) ClosePage(); };
            settings.Page.PreviewKeyDown += (sender, e) => { if (e.Key == Key.Escape) ClosePage(); };
            settings.Changed += Restart;
            foreach (Type type in Assembly.GetExecutingAssembly().GetTypes().Where(t => t.IsSubclassOf(typeof(Mod)) && !t.IsAbstract)) {
                var mod = (Mod)Activator.CreateInstance(type);
                mod.Preferences = settings.Preferences;
                mods.Add(mod);
            }
            string dir = AppDomain.CurrentDomain.BaseDirectory;
            process = Process.Start(new ProcessStartInfo(Path.Combine(dir, "DiscordDevelopment.exe")) {
                WorkingDirectory = dir, UseShellExecute = false
            });
            client.ProcessId = process.Id;
            timer.Tick += Tick;
            timer.Start();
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
            if (header != null) header.Dispose();
            if (inactive != null) inactive.Dispose();
            if (marker != null) marker.Dispose();
            page = null;
            header = null;
            inactive = null;
            marker = null;
            button.IsChecked = false;
        }

        void Clear()
        {
            ClosePage();
            if (tab != null) tab.Dispose();
            tab = null;
            foreach (var pane in decorations.Values) pane.Dispose();
            decorations.Clear();
        }

        void PlaceOverlay(ref Pane pane, FrameworkElement element, Rect bounds)
        {
            if (bounds.IsEmpty) {
                if (pane != null) pane.Dispose();
                pane = null;
                return;
            }
            if (pane == null) pane = new Pane(client.Window, element, true);
            pane.Place(bounds);
        }

        void ShowLayout(Layout layout, Rect bounds)
        {
            if (bounds.Width < 420 || bounds.Height < 260) { Clear(); return; }
            content = layout.Content;
            if (page != null && (content.IsEmpty || title != layout.Title)) ClosePage();
            title = layout.Title;
            if (page == null && !content.IsEmpty && !layout.Sidebar.IsEmpty)
                theme.Refresh(client.Window, bounds, layout);
            if (layout.Tab.IsEmpty) {
                if (tab != null) tab.Dispose();
                tab = null;
            } else {
                if (tab == null) tab = new Pane(client.Window, button);
                tab.Place(layout.Tab);
            }
            if (page != null) {
                page.Place(content);
                PlaceOverlay(ref header, headerBackground, layout.Heading);
                inactiveLabel.Text = layout.Title;
                PlaceOverlay(ref inactive, inactiveRow, layout.Selected);
                PlaceOverlay(ref marker, guideline, layout.Subsections);
            }
            visible.Clear();
            var frame = new Frame {
                Members = layout.Members, VoiceChannels = layout.Channels, Decorate = Decorate
            };
            if (!content.IsEmpty) {
                layout.Members.Clear();
                layout.Channels.Clear();
            }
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
                foreach (var mod in mods) Restart(mod.Id);
            }
            var active = GetForegroundWindow();
            if (page != null && active == window && focused) ClosePage();
            focused = page != null && (active == page.Handle || (tab != null && active == tab.Handle));
            if (window != active && (tab == null || active != tab.Handle) &&
                (page == null || active != page.Handle)) return;
            Box box;
            var origin = new System.Drawing.Point();
            if (!GetClientRect(window, out box) || !ClientToScreen(window, ref origin)) return;
            var bounds = new Rect(origin.X, origin.Y, box.right, box.bottom);
            bool members = running.Count > 0;
            reading = true;
            try {
                var layout = await Task.Run(() => Layout.Read(window, bounds, members));
                if (!process.HasExited) ShowLayout(layout, bounds);
            } catch (ElementNotAvailableException) {
                // Phoenix replaced the accessibility tree. Read the new one on the next frame.
            } catch (COMException) {
                // The view is changing or closing.
            } finally { reading = false; }
        }

        public void Dispose()
        {
            timer.Stop();
            foreach (var mod in mods) Stop(mod);
            Clear();
            process.Dispose();
        }

        [STAThread]
        static void Main()
        {
            bool first;
            using (var single = new Mutex(true, "Local\\DiscordFirebird", out first)) {
                if (!first) return;
                try {
                    var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
                    using (var host = new Host()) app.Run();
                } catch (Exception e) {
                    MessageBox.Show(e.GetBaseException().Message, "Discord Firebird");
                }
            }
        }
    }
}
