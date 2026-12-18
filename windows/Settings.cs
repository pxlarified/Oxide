using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;

namespace Firebird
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
        public Dictionary<string, Option> settings { get; set; }
        public object[] patches { get; set; }
    }

    class Settings
    {
        static readonly JavaScriptSerializer json = new JavaScriptSerializer();
        static readonly string dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".firebird");
        static readonly string file = Path.Combine(dir, "build.json");
        readonly Dictionary<string, object> build;
        readonly TextBlock notice;
        string original;
        public readonly Border Page;
        public readonly Dictionary<string, object> Preferences;
        public event Action<string> Changed;

        public Settings()
        {
            original = File.ReadAllText(file);
            build = json.Deserialize<Dictionary<string, object>>(original);
            if (build.ContainsKey("pending")) {
                var start = new ProcessStartInfo("node.exe", "windows-settings.mjs --apply") {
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
            var cards = (StackPanel)Page.FindName("Cards");
            foreach (var mod in json.ConvertToType<Manifest[]>(build["catalog"])) {
                var rows = new StackPanel();
                var options = new StackPanel { IsEnabled = (bool)Preferences[mod.id] };
                var master = (CheckBox)Row(rows, mod, mod.id, mod.name, null);
                master.Checked += delegate { options.IsEnabled = master.IsChecked == true; };
                master.Unchecked += delegate { options.IsEnabled = master.IsChecked == true; };
                var description = new TextBlock {
                    Text = mod.description, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 64, 0)
                };
                description.SetResourceReference(TextBlock.ForegroundProperty, "Secondary");
                rows.Children.Add(description);
                foreach (var pair in mod.settings)
                    Row(options, mod, mod.id + "." + pair.Key, pair.Value.label, pair.Value.choices);
                rows.Children.Add(options);
                rows.Margin = new Thickness(0, 0, 0, 32);
                cards.Children.Add(rows);
            }
        }

        public void ShowError(string error)
        {
            notice.Text = error;
        }

        Control Row(Panel parent, Manifest mod, string key, string label, string[] choices)
        {
            var row = new DockPanel { Margin = new Thickness(0, key == mod.id ? 0 : 20, 0, 0) };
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
            DockPanel.SetDock(input, Dock.Right);
            row.Children.Add(input);
            row.Children.Add(new TextBlock {
                Text = label, VerticalAlignment = VerticalAlignment.Center, TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 0, 12, 0), FontWeight = key == mod.id ? FontWeights.SemiBold : FontWeights.Normal,
                FontSize = 16
            });
            parent.Children.Add(row);
            return input;
        }

        bool Save(Manifest mod, string key, object value)
        {
            string temp = file + ".tmp";
            object old = Preferences[key];
            bool pending = build.ContainsKey("pending");
            try {
                if (File.ReadAllText(file) != original) throw new IOException("Settings changed on disk. Reopen Firebird.");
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
            notice.Text = build.ContainsKey("pending") ? "Quit and reopen Discord Firebird to apply patch changes." : "";
            if (Changed != null) Changed(mod.id);
            return true;
        }
    }
}
