using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media.Imaging;
using Forms = System.Windows.Forms;

static class Installer
{
    static readonly string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string target = Path.Combine(local, "Discord Oxide");
    static readonly string app = Path.Combine(target, "Discord Oxide.exe");
    static readonly Assembly package = Assembly.GetExecutingAssembly();
    static readonly string version = CurrentVersion();
    static Window window;
    static string source;
    static bool busy;
    static bool UseExisting { get { return source == null && File.Exists(Path.Combine(target, ".oxide", "build.json")); } }

    static T Find<T>(string name) { return (T)window.FindName(name); }

    static string CurrentVersion()
    {
        var attribute = (AssemblyInformationalVersionAttribute)Attribute.GetCustomAttribute(
            package, typeof(AssemblyInformationalVersionAttribute));
        return attribute != null ? attribute.InformationalVersion : null;
    }

    static string InstalledVersion()
    {
        string file = Path.Combine(target, ".oxide", "build.json");
        if (!File.Exists(file)) return null;
        try {
            var build = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(file));
            object value;
            return build != null && build.TryGetValue("version", out value) ? value as string : null;
        } catch {
            return null;
        }
    }

    static void Refresh()
    {
        bool installed = File.Exists(Path.Combine(target, ".oxide", "build.json"));
        string installedVersion = installed ? InstalledVersion() : null;
        Find<Button>("Install").Content = !installed ? "Install" :
            installedVersion != null && version != null && installedVersion != version ? "Update to v" + version :
            "Repair / update";
        Find<Button>("Launch").Visibility = File.Exists(app) ? Visibility.Visible : Visibility.Collapsed;
        Find<Button>("Remove").Visibility = installed ? Visibility.Visible : Visibility.Collapsed;
        Find<TextBlock>("SourceName").Text = UseExisting
            ? (installedVersion != null ? "Current Oxide installation (v" + installedVersion + ")" : "Current Oxide installation")
            : source == null ? "Download from Discord" : "Local installation";
        var path = Find<TextBlock>("SourcePath");
        path.Text = UseExisting ? target : source ?? "238 MB download";
        path.ToolTip = path.Text;
    }

    static void Run(string action)
    {
        string temp = Path.Combine(Path.GetTempPath(), "Oxide-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        try {
            foreach (string name in package.GetManifestResourceNames()) {
                string path = Path.Combine(temp, name);
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                using (var resource = package.GetManifestResourceStream(name))
                using (var file = File.Create(path)) resource.CopyTo(file);
            }
            var start = new ProcessStartInfo("node.exe", "windows/install.mjs " + action) {
                WorkingDirectory = temp, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardError = true, RedirectStandardOutput = true
            };
            start.EnvironmentVariables["OXIDE_SOURCE"] = source ?? "";
            using (var process = Process.Start(start)) {
                var output = process.StandardOutput.ReadToEndAsync();
                string error = process.StandardError.ReadToEnd();
                process.WaitForExit();
                if (process.ExitCode != 0) throw new Exception(error + output.Result);
            }
        } finally {
            Directory.Delete(temp, true);
        }
    }

    static async void Change(string action)
    {
        if (busy) return;
        if (action == "uninstall" && MessageBox.Show(window,
            "Remove the Oxide copy and its mod settings from " + target + "?",
            "Uninstall Oxide", MessageBoxButton.YesNo, MessageBoxImage.Question,
            MessageBoxResult.No) != MessageBoxResult.Yes) return;

        var status = Find<TextBlock>("Status");
        var progress = Find<ProgressBar>("Progress");
        busy = true;
        window.IsEnabled = false;
        progress.Visibility = Visibility.Visible;
        progress.IsIndeterminate = true;
        status.Text = action == "uninstall" ? "Removing Oxide..." :
            action == "update" ? "Updating Oxide..." :
            source == null ? "Downloading Phoenix and installing Oxide..." : "Checking Phoenix and installing Oxide...";
        try {
            await Task.Run(() => Run(action));
            status.Text = action == "uninstall" ? "Oxide was removed." : "Oxide is ready. Open User Settings to manage mods.";
        } catch (System.ComponentModel.Win32Exception) {
            status.Text = "Install Node.js 24 or newer and reopen Oxide.";
        } catch (Exception e) {
            status.Text = e.Message.Trim();
        } finally {
            busy = false;
            window.IsEnabled = true;
            progress.Visibility = Visibility.Hidden;
            progress.IsIndeterminate = false;
            Refresh();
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
        Find<TextBlock>("Version").Text = version != null ? "v" + version : "";
        Find<TextBlock>("Destination").Text = "Oxide keeps a separate copy in " + target;
        Find<TextBlock>("Status").Text = "Quit Discord before installing or updating. Requires Node.js 24.";
        Find<Button>("Browse").Click += delegate {
            using (var dialog = new Forms.FolderBrowserDialog {
                Description = "Select the folder containing DiscordDevelopment.exe", ShowNewFolderButton = false
            }) {
                if (dialog.ShowDialog() == Forms.DialogResult.OK) {
                    source = dialog.SelectedPath;
                    Refresh();
                }
            }
        };
        Find<Button>("Install").Click += delegate { Change(UseExisting ? "update" : "install"); };
        Find<Button>("Remove").Click += delegate { Change("uninstall"); };
        Find<Button>("Launch").Click += delegate {
            try { Process.Start(new ProcessStartInfo(app) { WorkingDirectory = target }); }
            catch (Exception e) { Find<TextBlock>("Status").Text = e.Message; }
        };
        window.Closing += (sender, args) => args.Cancel = busy;
        Refresh();
        application.Run(window);
    }
}
