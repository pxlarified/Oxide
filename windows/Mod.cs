using System;
using System.Collections.Generic;
using System.Windows;

namespace Firebird
{
    public sealed class Client
    {
        public int ProcessId { get; internal set; }
        public IntPtr Window { get; internal set; }
    }

    public sealed class Member
    {
        public string Label { get; internal set; }
        public Rect Bounds { get; internal set; }
    }

    public sealed class Channel
    {
        public string Label { get; internal set; }
        public Rect Bounds { get; internal set; }
        public Rect[] Actions { get; internal set; }
    }

    public sealed class Frame
    {
        public IEnumerable<Member> Members { get; internal set; }
        public IEnumerable<Channel> VoiceChannels { get; internal set; }
        public Action<Rect, string, string> Decorate { get; internal set; }
    }

    // One instance per enabled manifest. Changing its settings restarts the instance.
    public abstract class Mod
    {
        public abstract string Id { get; }
        internal Dictionary<string, object> Preferences;

        protected T Setting<T>(string key)
        {
            return (T)Preferences[Id + "." + key];
        }

        public virtual void Start(Client client) {}
        public virtual void Render(Frame frame) {}
        public virtual void Stop() {}
    }
}
