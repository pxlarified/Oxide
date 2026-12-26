using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media.Imaging;

static class Installer
{
    class State
    {
        public string version { get; set; }
        public string subtitle { get; set; }
        public string destination { get; set; }
        public string sourceName { get; set; }
        public string sourcePath { get; set; }
        public string installed { get; set; }
        public string primary { get; set; }
        public string launch { get; set; }
        public string confirmation { get; set; }
        public string status { get; set; }
        public string progress { get; set; }
    }

    static readonly Assembly package = Assembly.GetExecutingAssembly();
    static readonly string temp = Path.Combine(Path.GetTempPath(), "Oxide-" + Guid.NewGuid().ToString("N"));
    static Window window;
    static State state;
    static string source;
    static bool busy;

    static T Find<T>(string name) { return (T)window.FindName(name); }

    static void Refresh()
    {
        Find<TextBlock>("Version").Text = state.version;
        Find<TextBlock>("Subtitle").Text = state.subtitle;
        Find<TextBlock>("Destination").Text = state.destination;
        Find<TextBlock>("Installed").Text = state.installed;
        Find<Button>("Install").Content = state.primary;
        Find<Button>("Launch").Visibility = state.launch == "" ? Visibility.Collapsed : Visibility.Visible;
        Find<Button>("Remove").Visibility = state.installed == "" ? Visibility.Collapsed : Visibility.Visible;
        Find<Button>("Browse").Content = source == null ? "Browse" : "Reset";
        Find<TextBlock>("SourceName").Text = state.sourceName;
        var path = Find<TextBlock>("SourcePath");
        path.Text = state.sourcePath;
        path.ToolTip = path.Text;
    }

    static void Extract()
    {
        foreach (string name in package.GetManifestResourceNames()) {
            string path = Path.Combine(temp, name);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (var resource = package.GetManifestResourceStream(name))
            using (var file = File.Create(path)) resource.CopyTo(file);
        }
    }

    static string Run(string action, Action<string, int> update = null)
    {
        var start = new ProcessStartInfo(Path.Combine(temp, "node.exe"), "install.mjs " + action) {
            WorkingDirectory = temp, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardError = true, RedirectStandardOutput = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
        };
        start.EnvironmentVariables["OXIDE_SOURCE"] = source ?? "";
        using (var process = Process.Start(start)) {
            var output = process.StandardOutput.ReadToEndAsync();
            var messages = new StringBuilder();
            string line;
            while ((line = process.StandardError.ReadLine()) != null) {
                var fields = line.Split('\t');
                int percent;
                if (update != null && fields.Length == 3 && fields[0] == "OXIDE_PROGRESS" &&
                    int.TryParse(fields[1], out percent))
                    update(fields[2], percent);
                else messages.AppendLine(line);
            }
            string error = messages.ToString();
            process.WaitForExit();
            if (process.ExitCode != 0) throw new Exception(error.Trim());
            return action == "status" ? output.Result : error.Trim();
        }
    }

    static async void Change(string action)
    {
        if (busy) return;
        if (action == "uninstall" && MessageBox.Show(window, state.confirmation,
            "Uninstall Oxide", MessageBoxButton.YesNo, MessageBoxImage.Question,
            MessageBoxResult.No) != MessageBoxResult.Yes) return;

        var status = Find<TextBlock>("Status");
        var progress = Find<ProgressBar>("Progress");
        busy = true;
        window.IsEnabled = false;
        progress.Visibility = Visibility.Visible;
        progress.IsIndeterminate = true;
        status.Text = action == "uninstall" ? "Removing Oxide..." :
            action == "install" ? state.progress : "Checking installation...";
        try {
            if (state == null) await Task.Run(() => Extract());
            string notice = "";
            if (action != "status") {
                notice = await Task.Run(() => Run(action, (label, percent) => {
                    window.Dispatcher.Invoke(() => {
                        status.Text = label;
                        progress.IsIndeterminate = percent < 0;
                        progress.Value = Math.Max(0, percent);
                    });
                }));
                source = null;
            }
            string json = await Task.Run(() => Run("status"));
            state = new JavaScriptSerializer().Deserialize<State>(json);
            Refresh();
            if (notice == "") notice = "Open User Settings to manage mods.";
            status.Text = action == "uninstall" ? "Oxide was removed." :
                action == "install" ? "Oxide is ready. " + notice : state.status;
        } catch (Exception e) {
            status.Text = e.Message;
        } finally {
            busy = false;
            window.IsEnabled = true;
            Find<Button>("Install").IsEnabled = state != null;
            Find<Button>("Browse").IsEnabled = state != null;
            progress.Visibility = Visibility.Hidden;
            progress.IsIndeterminate = false;
        }
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    [STAThread]
    static void Main()
    {
        // Keep the installer's taskbar button separate from the client it launches.
        SetCurrentProcessExplicitAppUserModelID("Oxide.Installer");
        var application = new Application();
        using (var stream = package.GetManifestResourceStream("windows/Installer.xaml"))
            window = (Window)XamlReader.Load(stream);
        using (var icon = package.GetManifestResourceStream("windows/oxide.ico")) {
            var decoder = new IconBitmapDecoder(icon, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
            window.Icon = decoder.Frames.OrderByDescending(frame => frame.PixelWidth).First();
        }
        Find<Button>("Browse").Click += delegate {
            if (source != null) {
                source = null;
            } else {
                try {
                    source = FolderPicker.Show(window, "Select the folder containing DiscordDevelopment.exe");
                    if (source == null) return;
                } catch (Exception e) {
                    Find<TextBlock>("Status").Text = e.Message;
                    return;
                }
            }
            Change("status");
        };
        Find<Button>("Install").Click += delegate { Change("install"); };
        Find<Button>("Remove").Click += delegate { Change("uninstall"); };
        Find<Button>("Launch").Click += delegate {
            try { Process.Start(new ProcessStartInfo(state.launch) { WorkingDirectory = Path.GetDirectoryName(state.launch) }); }
            catch (Exception e) { Find<TextBlock>("Status").Text = e.Message; }
        };
        window.Closing += (sender, args) => args.Cancel = busy;
        window.Loaded += delegate { Change("status"); OxideUpdate.Check(); };
        try {
            application.Run(window);
        } finally {
            if (Directory.Exists(temp)) Directory.Delete(temp, true);
        }
    }
}
