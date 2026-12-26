using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;

static class OxideUpdate
{
    const string releases = "https://github.com/pxlarified/Oxide/releases/";

    class Release
    {
        public string tag_name { get; set; }
        public Asset[] assets { get; set; }
    }

    class Asset
    {
        public string name { get; set; }
        public string digest { get; set; }
    }

    static async Task<string> Download(WebClient client, string tag, Asset asset)
    {
        if (asset == null || String.IsNullOrEmpty(asset.digest)) throw new InvalidDataException();
        string dir = Path.Combine(Path.GetTempPath(), "Oxide-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        string file = Path.Combine(dir, "Oxide.exe");
        try {
            await client.DownloadFileTaskAsync(new Uri(releases + "download/" + tag + "/Oxide.exe"), file);
            await Task.Run(delegate {
                using (var stream = File.OpenRead(file))
                using (var sha = SHA256.Create()) {
                    string hash = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
                    if ("sha256:" + hash != asset.digest) throw new InvalidDataException();
                }
                // Preserve Windows' Internet zone checks when launching a downloaded executable.
                File.WriteAllText(file + ":Zone.Identifier", "[ZoneTransfer]\r\nZoneId=3\r\n");
            });
            return file;
        } catch {
            File.Delete(file);
            Directory.Delete(dir);
            throw;
        }
    }

    public static async void Check()
    {
        var info = (AssemblyInformationalVersionAttribute)Attribute.GetCustomAttribute(
            Assembly.GetExecutingAssembly(), typeof(AssemblyInformationalVersionAttribute));
        if (info == null) return;
        string current = info.InformationalVersion;
        using (var client = new WebClient()) {
            Release release;
            try {
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
                client.Headers[HttpRequestHeader.UserAgent] = "Oxide/" + current;
                var url = new Uri("https://api.github.com/repos/pxlarified/Oxide/releases/latest");
                string body = await client.DownloadStringTaskAsync(url);
                release = new JavaScriptSerializer().Deserialize<Release>(body);
            } catch {
                // A failed startup check should never interrupt Discord or installation.
                return;
            }
            if (release == null || !Regex.IsMatch(release.tag_name ?? "", @"\Av[0-9]+\.[0-9]+\.[0-9]+\z")) return;
            Version latest, installed;
            if (!Version.TryParse(release.tag_name.Substring(1), out latest) ||
                !Version.TryParse(current.Split('-')[0], out installed) ||
                latest < installed || (latest == installed && !current.Contains("-"))) return;

            string title = "Oxide " + release.tag_name + " is available";
            if (MessageBox.Show("You have v" + current + ". Download and open the new installer? Quit Discord before installing.",
                title, MessageBoxButton.YesNo) != MessageBoxResult.Yes) return;
            try {
                var asset = release.assets.FirstOrDefault(a => a.name == "Oxide.exe");
                string path = await Download(client, release.tag_name, asset);
                Process.Start(new ProcessStartInfo(path) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(path) });
            } catch {
                if (MessageBox.Show("Could not download, verify or open the Oxide update. View releases on GitHub?",
                    title, MessageBoxButton.YesNo) == MessageBoxResult.Yes) {
                    try { Process.Start(releases + "latest"); }
                    catch (Exception e) { MessageBox.Show(e.Message, title); }
                }
            }
        }
    }
}
