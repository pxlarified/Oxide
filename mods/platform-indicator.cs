using System;
using System.Collections.Generic;
using System.Windows;

namespace Firebird
{
    public sealed class PlatformIndicator : Mod
    {
        public override string Id { get { return "platform-indicator"; } }

        // Match a whole presence field. A username or custom status can contain "mobile".
        static readonly Dictionary<string, string> platforms = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            { "Online via mobile", "mobile" }, { "Online via desktop", "desktop" },
            { "Online via web", "web" }, { "Online via VR", "vr" }
        };
        static readonly Dictionary<string, string> icons = new Dictionary<string, string> {
            { "mobile", "\uE8EA" }, { "desktop", "\uE7F4" }, { "web", "\uE774" }, { "vr", "\uF7B0" }
        };

        public override void Render(Frame frame)
        {
            foreach (Member member in frame.Members) {
                var fields = member.Label.Split(',');
                var displayed = new HashSet<string>();
                double right = member.Bounds.Right - 8;
                for (int i = 1; i < fields.Length; i++) {
                    string platform;
                    if (!platforms.TryGetValue(fields[i].Trim(), out platform) ||
                        !Setting<bool>(platform) || !displayed.Add(platform)) continue;
                    right -= 18;
                    var bounds = new Rect(right, member.Bounds.Top + (member.Bounds.Height - 18) / 2, 18, 18);
                    frame.Decorate(bounds, icons[platform], platform);
                }
            }
        }
    }
}
