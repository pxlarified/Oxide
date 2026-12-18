using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace Oxide
{
    class Option
    {
        public string label { get; set; }
        public string[] choices { get; set; }
    }

    class Manifest
    {
        public string id { get; set; }
        public string name { get; set; }
        public string description { get; set; }
        public string voiceLabelPattern { get; set; }
        public Dictionary<string, Option> settings { get; set; }
        public object[] patches { get; set; }
    }

    class Settings
    {
        static readonly JavaScriptSerializer json = new JavaScriptSerializer();
        static readonly string dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".oxide");
        static readonly string file = Path.Combine(dir, "build.json");
        readonly Dictionary<string, object> build;
        readonly TextBlock notice;
        readonly Border restartBanner;
        readonly ScrollViewer viewport;
        readonly Stopwatch scrollTime = new Stopwatch();
        double scrollPosition, scrollTarget;
        string original;
        public readonly Border Page;
        public readonly Regex VoiceLabel;
        public readonly Dictionary<string, object> Preferences;
        public event Action<string> Changed;
        public event Action RestartRequested;

        public Settings()
        {
            original = File.ReadAllText(file);
            build = json.Deserialize<Dictionary<string, object>>(original);
            if (build.ContainsKey("pending")) {
                string node = Path.Combine(dir, "node.exe");
                var start = new ProcessStartInfo(File.Exists(node) ? node : "node.exe", "windows-settings.mjs --apply") {
                    WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true,
                    RedirectStandardError = true
                };
                using (var process = Process.Start(start)) {
                    string error = process.StandardError.ReadToEnd();
                    process.WaitForExit();
                    if (process.ExitCode != 0) throw new Exception(error);
                }
                original = File.ReadAllText(file);
                build = json.Deserialize<Dictionary<string, object>>(original);
            }
            Preferences = (Dictionary<string, object>)build["preferences"];
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("windows/Settings.xaml"))
                Page = (Border)XamlReader.Load(stream);
            notice = (TextBlock)Page.FindName("Notice");
            restartBanner = (Border)Page.FindName("RestartBanner");
            var restart = (Button)Page.FindName("Restart");
            restart.Click += delegate { if (RestartRequested != null) RestartRequested(); };
            var versionText = (TextBlock)Page.FindName("Version");
            object installedVersion;
            string version = build.TryGetValue("version", out installedVersion) ? installedVersion as string : null;
            if (version == null) {
                var attribute = (AssemblyInformationalVersionAttribute)Attribute.GetCustomAttribute(
                    Assembly.GetExecutingAssembly(), typeof(AssemblyInformationalVersionAttribute));
                version = attribute != null ? attribute.InformationalVersion : null;
            }
            if (version != null) versionText.Text = "v" + version;
            viewport = (ScrollViewer)Page.FindName("Viewport");
            viewport.PreviewMouseWheel += ScrollWheel;
            viewport.PreviewMouseDown += delegate { StopScrolling(); };
            viewport.PreviewKeyDown += delegate { StopScrolling(); };
            viewport.Unloaded += delegate { StopScrolling(); };
            viewport.ScrollChanged += (sender, e) => {
                if (e.ExtentHeightChange != 0 || e.ViewportHeightChange != 0) StopScrolling();
            };
            var cards = (StackPanel)Page.FindName("Cards");
            foreach (var mod in json.ConvertToType<Manifest[]>(build["catalog"])) {
                if (mod.voiceLabelPattern != null) VoiceLabel = new Regex(mod.voiceLabelPattern);
                var row = new Grid { Margin = new Thickness(0, 0, 0, 8) };
                var details = new StackPanel {
                    Margin = new Thickness(32, 4, 0, 8), VerticalAlignment = VerticalAlignment.Top
                };
                var options = new StackPanel { IsEnabled = (bool)Preferences[mod.id] };
                var master = (CheckBox)Input(mod, mod.id, mod.name, null);
                master.HorizontalAlignment = HorizontalAlignment.Right;
                master.VerticalAlignment = VerticalAlignment.Top;
                master.Margin = new Thickness(0, 8, 0, 0);
                master.Checked += delegate { options.IsEnabled = master.IsChecked == true; };
                master.Unchecked += delegate { options.IsEnabled = master.IsChecked == true; };
                var description = new TextBlock {
                    Text = mod.description, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 12, 4)
                };
                description.SetResourceReference(TextBlock.ForegroundProperty, "Secondary");
                details.Children.Add(description);
                foreach (var pair in mod.settings) {
                    var option = pair.Value;
                    var input = Input(mod, mod.id + "." + pair.Key, option.label, option.choices);
                    var line = new DockPanel { Margin = new Thickness(0, 8, 0, 0) };
                    DockPanel.SetDock(input, Dock.Right);
                    line.Children.Add(input);
                    line.Children.Add(new TextBlock {
                        Text = option.label, VerticalAlignment = VerticalAlignment.Center, TextWrapping = TextWrapping.Wrap,
                        Margin = new Thickness(0, 0, 12, 0), FontWeight = FontWeights.SemiBold, FontSize = 16
                    });
                    options.Children.Add(line);
                }
                details.Children.Add(options);
                var expander = new Expander { Header = mod.name, Content = details };
                expander.Expanded += AnimateDetails;
                expander.Collapsed += AnimateDetails;
                AutomationProperties.SetName(expander, mod.name);
                row.Children.Add(expander);
                row.Children.Add(master);
                cards.Children.Add(row);
            }
        }

        static void AnimateDetails(object sender, RoutedEventArgs e)
        {
            var expander = (Expander)sender;
            var presenter = (ContentPresenter)expander.Template.FindName("Details", expander);
            var arrow = (FrameworkElement)expander.Template.FindName("Arrow", expander);
            bool open = expander.IsExpanded;
            var rotation = arrow.RenderTransform as RotateTransform ?? new RotateTransform();
            arrow.RenderTransform = rotation;
            var duration = TimeSpan.FromMilliseconds(SystemParameters.ClientAreaAnimation ? 160 : 0);
            var ease = new QuadraticEase { EasingMode = EasingMode.EaseOut };
            rotation.BeginAnimation(RotateTransform.AngleProperty,
                new DoubleAnimation(open ? 90 : 0, duration) { EasingFunction = ease });

            // Measure wrapped text at the available width and reverse from the current height.
            double from = presenter.Visibility == Visibility.Collapsed ? 0 : presenter.ActualHeight;
            presenter.Visibility = Visibility.Visible;
            presenter.IsHitTestVisible = open;
            KeyboardNavigation.SetTabNavigation(presenter, open ? KeyboardNavigationMode.Continue : KeyboardNavigationMode.None);
            var details = (FrameworkElement)expander.Content;
            details.Measure(new Size(expander.ActualWidth, double.PositiveInfinity));
            double target = open ? details.DesiredSize.Height : 0;
            var slide = new DoubleAnimation(from, target, duration) {
                EasingFunction = ease
            };
            slide.Completed += delegate {
                // Replaced animations can still complete after another click.
                if (expander.IsExpanded != open || presenter.Height != target) return;
                if (!open) presenter.Visibility = Visibility.Collapsed;
                presenter.BeginAnimation(FrameworkElement.HeightProperty, null);
            };
            presenter.BeginAnimation(FrameworkElement.HeightProperty, slide);
        }

        void ScrollWheel(object sender, MouseWheelEventArgs e)
        {
            if (viewport.ScrollableHeight <= 0) return;
            e.Handled = true;
            int lines = SystemParameters.WheelScrollLines;
            // Phoenix moves 100 pixels per notch at Windows' default three lines.
            double step = lines < 0 ? viewport.ViewportHeight : lines * (100.0 / 3);
            double distance = -step * e.Delta / Mouse.MouseWheelDeltaForOneLine;
            if (distance == 0) return;

            // Accumulate wheel ticks without restarting the frame clock.
            if (!scrollTime.IsRunning) {
                scrollPosition = scrollTarget = viewport.VerticalOffset;
                CompositionTarget.Rendering += ScrollFrame;
                scrollTime.Restart();
            } else if ((scrollTarget - scrollPosition) * distance < 0 &&
                       Math.Abs(scrollTarget - scrollPosition) > Math.Abs(distance)) {
                // Drop a backlog that would keep moving in the old direction.
                scrollTarget = scrollPosition;
            }
            scrollTarget = Math.Max(0, Math.Min(viewport.ScrollableHeight, scrollTarget + distance));
        }

        void ScrollFrame(object sender, EventArgs e)
        {
            // Ease over successive frames, independent of the display refresh rate.
            double remaining = Math.Exp(-scrollTime.Elapsed.TotalMilliseconds / 16);
            scrollTime.Restart();
            scrollPosition = scrollTarget + (scrollPosition - scrollTarget) * remaining;
            if (Math.Abs(scrollTarget - scrollPosition) < 0.5) {
                scrollPosition = scrollTarget;
                StopScrolling();
            }
            viewport.ScrollToVerticalOffset(scrollPosition);
        }

        void StopScrolling()
        {
            if (!scrollTime.IsRunning) return;
            CompositionTarget.Rendering -= ScrollFrame;
            scrollTime.Reset();
        }

        public void ShowError(string error)
        {
            notice.Text = error;
        }

        Control Input(Manifest mod, string key, string label, string[] choices)
        {
            Control input;
            if (choices == null) {
                var toggle = new CheckBox { IsChecked = (bool)Preferences[key] };
                RoutedEventHandler change = delegate {
                    if (!Equals(toggle.IsChecked, Preferences[key]) && !Save(mod, key, toggle.IsChecked == true))
                        toggle.IsChecked = (bool)Preferences[key];
                };
                toggle.Checked += change;
                toggle.Unchecked += change;
                input = toggle;
            } else {
                var menu = new ComboBox { ItemsSource = choices, SelectedItem = Preferences[key], MinWidth = 100 };
                menu.SelectionChanged += delegate {
                    if (!Equals(menu.SelectedItem, Preferences[key]) && !Save(mod, key, menu.SelectedItem))
                        menu.SelectedItem = Preferences[key];
                };
                input = menu;
            }
            AutomationProperties.SetName(input, label);
            return input;
        }

        bool Save(Manifest mod, string key, object value)
        {
            string temp = file + ".tmp";
            object old = Preferences[key];
            bool pending = build.ContainsKey("pending");
            try {
                if (File.ReadAllText(file) != original) throw new IOException("Settings changed on disk. Reopen Oxide.");
                Preferences[key] = value;
                if (mod.patches.Length > 0) build["pending"] = true;
                string updated = json.Serialize(build);
                File.WriteAllText(temp, updated);
                File.Replace(temp, file, null);
                original = updated;
            } catch (Exception error) {
                Preferences[key] = old;
                if (!pending) build.Remove("pending");
                notice.Text = error.Message;
                return false;
            }
            notice.Text = "";
            if (build.ContainsKey("pending")) restartBanner.Visibility = Visibility.Visible;
            if (Changed != null) Changed(mod.id);
            return true;
        }
    }
}
