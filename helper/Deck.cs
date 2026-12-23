// Actions Windows du deck. Ecrit en C# 5, la version que Windows PowerShell 5.1 sait compiler.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Deck
{
    public static string Run(string cmd, string[] a)
    {
        switch (cmd)
        {
            case "ping": return "pong";
            case "keys": Keys(a[0]); return "";
            case "volume": Volume(a[0], Num(a[1])); return "";
            case "appvolume": AppVolume(a[0], a[1], Num(a[2])); return "";
            case "mic": ToggleMic(); return "";
            case "open": Open(a[0], a[1]); return "";
            case "opendir": OpenDir(a[0]); return "";
            case "close": Close(a[0], a[1] == "1"); return "";
            case "lock": if (!LockWorkStation()) throw new Exception("Windows a refusé le verrouillage"); return "";
            case "state": return State(a[0]);
            case "running": return Running();
            case "windows": return Windows();
            case "front": return ToFront(a[0]);
            case "frontwindow": return WindowToFront(new IntPtr(long.Parse(a[0], CultureInfo.InvariantCulture)));
            case "mixer": return Mixer();
            case "setappvolume": SetAppVolume(a[0], Num(a[1])); return "";
            case "output": return NextOutput();
            case "type": TypeText(a[0], a[1] == "1"); return "";
            case "move": Mouse(int.Parse(a[0], CultureInfo.InvariantCulture), int.Parse(a[1], CultureInfo.InvariantCulture), 0, 1); return "";
            case "scroll": Mouse(0, 0, int.Parse(a[0], CultureInfo.InvariantCulture), 0x800); return "";
            case "click": Click(a[0]); return "";
            case "clickat": ClickAt(int.Parse(a[0], CultureInfo.InvariantCulture), int.Parse(a[1], CultureInfo.InvariantCulture)); return "";
            case "dpi": SetProcessDPIAware(); return "";
            case "power": Power(a[0]); return "";
            case "sound": Sound(a[0], int.Parse(a[1], CultureInfo.InvariantCulture)); return "";
            case "beep": System.Media.SystemSounds.Exclamation.Play(); return "";
            case "crop": return Crop(a[0]);
            case "icon": return Icon(a[0]);
        }
        throw new Exception("Commande inconnue : " + cmd);
    }

    static float Num(string s) { return float.Parse(s, CultureInfo.InvariantCulture); }
    static float Clamp(float v) { return Math.Max(0f, Math.Min(1f, v)); }

    // ---------- Clavier ----------
    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)]
    struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public UNION u; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint n, INPUT[] inputs, int size);
    [DllImport("user32.dll")]
    static extern uint MapVirtualKey(uint code, uint type);
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool LockWorkStation();

    static bool Extended(int vk)
    {
        return (vk >= 0x21 && vk <= 0x28) || vk == 0x2C || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || (vk >= 0xAD && vk <= 0xB3);
    }

    static void Key(int vk, bool up)
    {
        INPUT[] i = new INPUT[1];
        i[0].type = 1;
        i[0].u.ki.vk = (ushort)vk;
        i[0].u.ki.scan = (ushort)MapVirtualKey((uint)vk, 0);
        i[0].u.ki.flags = (Extended(vk) ? 1u : 0u) | (up ? 2u : 0u);
        if (SendInput(1, i, Marshal.SizeOf(typeof(INPUT))) == 0)
            throw new Exception("Windows a bloqué la touche (une appli lancée en administrateur est au premier plan ?)");
    }

    static void Keys(string csv)
    {
        List<int> down = new List<int>();
        try
        {
            foreach (string s in csv.Split(','))
            {
                int vk = int.Parse(s, CultureInfo.InvariantCulture);
                Key(vk, false);
                down.Add(vk);
                Thread.Sleep(8);
            }
            Thread.Sleep(45);
        }
        finally
        {
            // Toujours relacher, sinon Ctrl ou Alt resterait enfonce
            for (int i = down.Count - 1; i >= 0; i--) { try { Key(down[i], true); } catch { } }
        }
    }

    static void Send(INPUT[] i)
    {
        if (SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(INPUT))) == 0)
            throw new Exception("Windows a bloqué l'action (une appli lancée en administrateur est au premier plan ?)");
    }

    static void TypeText(string text, bool enter)
    {
        foreach (char c in text.Replace("\r", ""))
        {
            if (c == '\n') { Key(0x0D, false); Key(0x0D, true); continue; }
            INPUT[] i = new INPUT[2];
            for (int k = 0; k < 2; k++) { i[k].type = 1; i[k].u.ki.scan = c; i[k].u.ki.flags = 4u | (k == 1 ? 2u : 0u); }
            Send(i);
            Thread.Sleep(2);
        }
        if (enter) { Thread.Sleep(30); Key(0x0D, false); Key(0x0D, true); }
    }

    static void Mouse(int dx, int dy, int wheel, uint flags)
    {
        INPUT[] i = new INPUT[1];
        i[0].type = 0; i[0].u.mi.dx = dx; i[0].u.mi.dy = dy; i[0].u.mi.data = unchecked((uint)wheel); i[0].u.mi.flags = flags;
        Send(i);
    }

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")]
    static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    static extern bool GetCursorPos(out System.Drawing.Point p);

    // Clique a un endroit de l'ecran, puis remet la souris ou elle etait
    static void ClickAt(int x, int y)
    {
        System.Drawing.Point p; GetCursorPos(out p);
        SetCursorPos(x, y); Thread.Sleep(40); Click("left"); Thread.Sleep(40); SetCursorPos(p.X, p.Y);
    }

    static void Click(string b)
    {
        uint d = b == "right" ? 8u : 2u;
        Mouse(0, 0, 0, d); Thread.Sleep(15); Mouse(0, 0, 0, d * 2);
    }

    // ---------- Alimentation ----------
    [DllImport("powrprof.dll", SetLastError = true)]
    static extern bool SetSuspendState(bool hibernate, bool force, bool noWake);
    [DllImport("user32.dll")]
    static extern bool PostMessage(IntPtr w, uint msg, IntPtr wp, IntPtr lp);

    static void Power(string what)
    {
        if (what == "shutdown" || what == "restart")
        {
            ProcessStartInfo i = new ProcessStartInfo("shutdown.exe", (what == "restart" ? "/r" : "/s") + " /t 5");
            i.UseShellExecute = false; i.CreateNoWindow = true;
            using (Process p = Process.Start(i)) { }
            return;
        }
        // Un peu plus tard, pour que la reponse ait le temps de partir vers le telephone
        ThreadPool.QueueUserWorkItem(delegate
        {
            Thread.Sleep(600);
            if (what == "sleep") SetSuspendState(false, false, false);
            else PostMessage(new IntPtr(0xFFFF), 0x112, new IntPtr(0xF170), new IntPtr(2));
        });
    }

    [DllImport("winmm.dll", CharSet = CharSet.Unicode)]
    static extern int mciSendString(string cmd, StringBuilder ret, int len, IntPtr w);

    static void Sound(string path, int volume)
    {
        mciSendString("close deckson", null, 0, IntPtr.Zero);
        if (mciSendString("open \"" + path + "\" type mpegvideo alias deckson", null, 0, IntPtr.Zero) != 0) throw new Exception("Windows n'arrive pas à lire ce son");
        mciSendString("setaudio deckson volume to " + (volume * 10).ToString(CultureInfo.InvariantCulture), null, 0, IntPtr.Zero);
        if (mciSendString("play deckson", null, 0, IntPtr.Zero) != 0) throw new Exception("Windows n'arrive pas à jouer ce son");
    }

    // ---------- Son ----------
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        void EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices);
        void GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    }
    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        void GetCount(out uint n);
        void Item(uint i, out IMMDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        void Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
        void OpenPropertyStore(int access, out IPropertyStore store);
        void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    struct PROPKEY { public Guid fmt; public int pid; }
    [StructLayout(LayoutKind.Sequential)]
    struct PROPVARIANT { public ushort vt; public ushort r1; public ushort r2; public ushort r3; public IntPtr p; public IntPtr p2; }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        void GetCount(out int n);
        void GetAt(int i, out PROPKEY k);
        void GetValue(ref PROPKEY k, out PROPVARIANT v);
    }
    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PROPVARIANT v);
    // Interface non documentee de Windows, celle qu'utilisent tous les outils pour changer de sortie son
    [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]
    class PolicyConfig { }
    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        void M1(); void M2(); void M3(); void M4(); void M5(); void M6(); void M7(); void M8(); void M9(); void M10();
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
    }
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        void RegisterControlChangeNotify(IntPtr p);
        void UnregisterControlChangeNotify(IntPtr p);
        void GetChannelCount(out uint n);
        void SetMasterVolumeLevel(float db, ref Guid ctx);
        void SetMasterVolumeLevelScalar(float v, ref Guid ctx);
        void GetMasterVolumeLevel(out float db);
        void GetMasterVolumeLevelScalar(out float v);
        void SetChannelVolumeLevel(uint c, float db, ref Guid ctx);
        void SetChannelVolumeLevelScalar(uint c, float v, ref Guid ctx);
        void GetChannelVolumeLevel(uint c, out float db);
        void GetChannelVolumeLevelScalar(uint c, out float v);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2
    {
        void GetAudioSessionControl(IntPtr g, int f, out IntPtr c);
        void GetSimpleAudioVolume(IntPtr g, int f, out IntPtr v);
        void GetSessionEnumerator(out IAudioSessionEnumerator e);
    }
    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator
    {
        void GetCount(out int n);
        void GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s);
    }
    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2
    {
        void GetState(out int s);
        void GetDisplayName(out IntPtr s);
        void SetDisplayName(IntPtr s, IntPtr g);
        void GetIconPath(out IntPtr s);
        void SetIconPath(IntPtr s, IntPtr g);
        void GetGroupingParam(out Guid g);
        void SetGroupingParam(IntPtr g, IntPtr c);
        void RegisterAudioSessionNotification(IntPtr p);
        void UnregisterAudioSessionNotification(IntPtr p);
        void GetSessionIdentifier(out IntPtr s);
        void GetSessionInstanceIdentifier(out IntPtr s);
        [PreserveSig] int GetProcessId(out uint pid);
    }
    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume
    {
        void SetMasterVolume(float v, ref Guid ctx);
        void GetMasterVolume(out float v);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        void GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    static Guid ctx = Guid.Empty;

    static object Activate(IMMDevice d, Type t)
    {
        Guid iid = t.GUID;
        object o;
        d.Activate(ref iid, 23, IntPtr.Zero, out o);
        return o;
    }

    static IAudioEndpointVolume Endpoint(int flow)
    {
        IMMDeviceEnumerator e = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDevice d;
        try { e.GetDefaultAudioEndpoint(flow, flow == 1 ? 2 : 1, out d); }
        catch (Exception) { throw new Exception(flow == 1 ? "Aucun micro trouvé" : "Aucune sortie son trouvée"); }
        return (IAudioEndpointVolume)Activate(d, typeof(IAudioEndpointVolume));
    }

    static List<IMMDevice> Devices(int flow)
    {
        IMMDeviceEnumerator e = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        IMMDeviceCollection c;
        e.EnumAudioEndpoints(flow, 1, out c);
        uint n;
        c.GetCount(out n);
        List<IMMDevice> l = new List<IMMDevice>();
        for (uint i = 0; i < n; i++) { IMMDevice d; c.Item(i, out d); l.Add(d); }
        return l;
    }

    static void Volume(string what, float step)
    {
        IAudioEndpointVolume v = Endpoint(0);
        if (what == "mute") { bool m; v.GetMute(out m); Marshal.ThrowExceptionForHR(v.SetMute(!m, ref ctx)); return; }
        float cur;
        v.GetMasterVolumeLevelScalar(out cur);
        if (what == "set") cur = step; else cur += what == "up" ? step : -step;
        v.SetMasterVolumeLevelScalar(Clamp(cur), ref ctx);
        if (what == "up") Marshal.ThrowExceptionForHR(v.SetMute(false, ref ctx));
    }

    static void ToggleMic()
    {
        bool m;
        Endpoint(1).GetMute(out m);
        // Tous les micros, pour que "coupe" veuille vraiment dire coupe
        foreach (IMMDevice d in Devices(1))
            Marshal.ThrowExceptionForHR(((IAudioEndpointVolume)Activate(d, typeof(IAudioEndpointVolume))).SetMute(!m, ref ctx));
    }

    static List<ISimpleAudioVolume> Sessions(string process)
    {
        HashSet<uint> pids = new HashSet<uint>();
        foreach (Process p in Process.GetProcessesByName(process)) { pids.Add((uint)p.Id); p.Dispose(); }
        List<ISimpleAudioVolume> l = new List<ISimpleAudioVolume>();
        if (pids.Count == 0) return l;
        foreach (IMMDevice d in Devices(0))
        {
            IAudioSessionEnumerator e;
            ((IAudioSessionManager2)Activate(d, typeof(IAudioSessionManager2))).GetSessionEnumerator(out e);
            int n;
            e.GetCount(out n);
            for (int i = 0; i < n; i++)
            {
                object s;
                e.GetSession(i, out s);
                uint pid;
                ((IAudioSessionControl2)s).GetProcessId(out pid);
                if (pids.Contains(pid)) l.Add((ISimpleAudioVolume)s);
            }
        }
        return l;
    }

    static string DeviceName(IMMDevice d)
    {
        IPropertyStore s;
        d.OpenPropertyStore(0, out s);
        PROPKEY k = new PROPKEY(); k.fmt = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); k.pid = 14;
        PROPVARIANT v;
        s.GetValue(ref k, out v);
        try { return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "sortie inconnue"; }
        finally { PropVariantClear(ref v); }
    }

    static string NextOutput()
    {
        List<IMMDevice> l = Devices(0);
        if (l.Count < 2) throw new Exception("Une seule sortie son est branchée");
        IMMDevice cur;
        ((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out cur);
        string id; cur.GetId(out id);
        int at = -1;
        for (int i = 0; i < l.Count; i++) { string x; l[i].GetId(out x); if (x == id) at = i; }
        IMMDevice next = l[(at + 1) % l.Count];
        next.GetId(out id);
        IPolicyConfig p = (IPolicyConfig)new PolicyConfig();
        for (int role = 0; role < 3; role++) Marshal.ThrowExceptionForHR(p.SetDefaultEndpoint(id, role));
        return DeviceName(next);
    }

    // Vrai nom de l'appli (« Google Chrome »), pas celui du fichier
    static string NiceName(Process p) { try { return Clean(p.MainModule.FileVersionInfo.FileDescription ?? ""); } catch { return ""; } }

    static string Mixer()
    {
        SortedDictionary<string, string> found = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (IMMDevice d in Devices(0))
        {
            IAudioSessionEnumerator e;
            ((IAudioSessionManager2)Activate(d, typeof(IAudioSessionManager2))).GetSessionEnumerator(out e);
            int n; e.GetCount(out n);
            for (int i = 0; i < n; i++)
            {
                object s; e.GetSession(i, out s);
                uint pid; ((IAudioSessionControl2)s).GetProcessId(out pid);
                if (pid == 0) continue;
                try
                {
                    using (Process p = Process.GetProcessById((int)pid))
                    {
                        if (found.ContainsKey(p.ProcessName)) continue;
                        float v; bool m;
                        ((ISimpleAudioVolume)s).GetMasterVolume(out v); ((ISimpleAudioVolume)s).GetMute(out m);
                        found[p.ProcessName] = v.ToString("0.###", CultureInfo.InvariantCulture) + "\t" + (m ? "1" : "0") + "\t" + NiceName(p);
                    }
                }
                catch (ArgumentException) { }
                catch (InvalidOperationException) { }
            }
        }
        StringBuilder b = new StringBuilder();
        foreach (KeyValuePair<string, string> k in found) b.Append(k.Key).Append('\t').Append(k.Value).Append('\n');
        return b.ToString();
    }

    static void SetAppVolume(string process, float v)
    {
        foreach (ISimpleAudioVolume s in Sessions(process))
        {
            s.SetMasterVolume(Clamp(v), ref ctx);
            Marshal.ThrowExceptionForHR(s.SetMute(false, ref ctx));
        }
    }

    static void AppVolume(string process, string what, float step)
    {
        List<ISimpleAudioVolume> l = Sessions(process);
        if (l.Count == 0) throw new Exception(process + " n'a pas de son ouvert pour l'instant");
        bool m;
        l[0].GetMute(out m);
        foreach (ISimpleAudioVolume v in l)
        {
            if (what == "mute") { Marshal.ThrowExceptionForHR(v.SetMute(!m, ref ctx)); continue; }
            float cur;
            v.GetMasterVolume(out cur);
            v.SetMasterVolume(Clamp(cur + (what == "up" ? step : -step)), ref ctx);
            if (what == "up") Marshal.ThrowExceptionForHR(v.SetMute(false, ref ctx));
        }
    }

    // ---------- Applis ----------
    static void Open(string path, string args)
    {
        ProcessStartInfo i = new ProcessStartInfo();
        if (path.StartsWith("shell:", StringComparison.OrdinalIgnoreCase)) { i.FileName = "explorer.exe"; i.Arguments = "\"" + path + "\""; }
        else
        {
            i.FileName = Environment.ExpandEnvironmentVariables(path);
            i.Arguments = args;
            if (File.Exists(i.FileName)) i.WorkingDirectory = Path.GetDirectoryName(i.FileName);
        }
        i.UseShellExecute = true;
        using (Process p = Process.Start(i)) { }
    }

    // Seulement un dossier : ce bouton ne peut pas lancer un programme
    static void OpenDir(string path)
    {
        string dir = Environment.ExpandEnvironmentVariables(path);
        ProcessStartInfo i = new ProcessStartInfo();
        if (dir.StartsWith("shell:", StringComparison.OrdinalIgnoreCase)) { i.FileName = "explorer.exe"; i.Arguments = "\"" + dir + "\""; }
        else { if (!Directory.Exists(dir)) throw new Exception("Ce dossier n'existe pas sur le PC"); i.FileName = Path.GetFullPath(dir).TrimEnd('\\') + "\\"; }
        i.UseShellExecute = true;
        using (Process p = Process.Start(i)) { }
    }

    static void Close(string name, bool force)
    {
        Process[] all = Process.GetProcessesByName(name);
        if (all.Length == 0) throw new Exception(name + " n'est pas ouvert");
        int done = 0;
        foreach (Process p in all)
        {
            using (p)
            {
                try { if (force) { p.Kill(); done++; } else if (p.CloseMainWindow()) done++; }
                catch (InvalidOperationException) { done++; }
                catch (System.ComponentModel.Win32Exception) { }
            }
        }
        if (done == 0) throw new Exception(force ? "Windows a refusé de fermer " + name : name + " n'a pas de fenêtre à fermer : active « Forcer la fermeture »");
    }

    static string Running()
    {
        SortedDictionary<string, string> d = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (Process p in Process.GetProcesses())
            using (p) { try { if (p.MainWindowTitle.Length > 0) d[p.ProcessName] = p.MainWindowTitle; } catch { } }
        StringBuilder b = new StringBuilder();
        foreach (KeyValuePair<string, string> k in d) b.Append(k.Key).Append('\t').Append(k.Value.Replace('\n', ' ').Replace('\t', ' ')).Append('\n');
        return b.ToString();
    }

    // Applis avec une fenetre : numero, programme, titre, fichier, nom lisible
    static string Windows()
    {
        StringBuilder b = new StringBuilder();
        foreach (Process p in Process.GetProcesses())
            using (p)
            {
                try
                {
                    if (p.MainWindowHandle == IntPtr.Zero || p.MainWindowTitle.Length == 0) continue;
                    string file = "", nice = "";
                    try { file = p.MainModule.FileName; nice = p.MainModule.FileVersionInfo.FileDescription ?? ""; } catch { }
                    b.Append(p.Id.ToString(CultureInfo.InvariantCulture)).Append('\t').Append(p.ProcessName).Append('\t').Append(Clean(p.MainWindowTitle)).Append('\t').Append(Clean(file)).Append('\t').Append(Clean(nice)).Append('\n');
                }
                catch { }
            }
        return b.ToString();
    }
    static string Clean(string s) { return s.Replace('\n', ' ').Replace('\r', ' ').Replace('\t', ' ').Trim(); }

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr w, int how);
    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr w);
    static string ToFront(string name)
    {
        foreach (Process p in Process.GetProcessesByName(name))
            using (p) { IntPtr w = p.MainWindowHandle; if (w != IntPtr.Zero) { if (IsIconic(w)) ShowWindow(w, 9); SetForegroundWindow(w); return "1"; } }
        return "";
    }

    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);

    static string WindowToFront(IntPtr w)
    {
        if (IsIconic(w)) ShowWindow(w, 9);
        SetForegroundWindow(w);
        for (int i = 0; i < 10; i++) { if (GetForegroundWindow() == w) return "1"; Thread.Sleep(30); }
        return "";
    }

    static string Front()
    {
        uint pid;
        GetWindowThreadProcessId(GetForegroundWindow(), out pid);
        try { using (Process p = Process.GetProcessById((int)pid)) return p.ProcessName; } catch { return ""; }
    }

    // Une ligne par info : volume, muet, micro coupe, applis surveillees qui tournent, appli au premier plan
    static string State(string watched)
    {
        float vol = -1; bool muted = false; string mic = "", front = "";
        try { IAudioEndpointVolume v = Endpoint(0); v.GetMasterVolumeLevelScalar(out vol); v.GetMute(out muted); } catch { }
        try { bool m; Endpoint(1).GetMute(out m); mic = m ? "1" : "0"; } catch { }
        try { front = Front(); } catch { }
        List<string> on = new List<string>();
        foreach (string n in watched.Split(new char[] { '|' }, StringSplitOptions.RemoveEmptyEntries))
        {
            Process[] ps = Process.GetProcessesByName(n);
            if (ps.Length > 0) on.Add(n);
            foreach (Process p in ps) p.Dispose();
        }
        return vol.ToString("0.###", CultureInfo.InvariantCulture) + "\n" + (muted ? "1" : "0") + "\n" + mic + "\n" + string.Join("|", on.ToArray()) + "\n" + front;
    }

    // ---------- Icones ----------
    [StructLayout(LayoutKind.Sequential)]
    struct SIZE { public int cx; public int cy; }
    [ComImport, Guid("BCC18B79-BA16-442F-80C4-8A59C30C463B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr bmp); }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHCreateItemFromParsingName(string path, IntPtr bc, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr o);
    [DllImport("user32.dll")]
    static extern IntPtr GetDC(IntPtr w);
    [DllImport("user32.dll")]
    static extern int ReleaseDC(IntPtr w, IntPtr dc);
    [StructLayout(LayoutKind.Sequential)]
    struct BITMAPINFOHEADER
    {
        public uint size; public int w; public int h; public ushort planes; public ushort bits; public uint comp;
        public uint img; public int xp; public int yp; public uint used; public uint imp; public uint pad;
    }
    [DllImport("gdi32.dll")]
    static extern int GetDIBits(IntPtr dc, IntPtr bmp, uint start, uint lines, IntPtr bits, ref BITMAPINFOHEADER bi, uint usage);

    // La pochette de Spotify arrive parfois avec des bords transparents et un bandeau : on garde le carre
    static string Crop(string base64)
    {
        using (MemoryStream i = new MemoryStream(Convert.FromBase64String(base64)))
        using (Bitmap b = new Bitmap(i))
        {
            if (b.Width != 300 || b.Height != 300 || b.GetPixel(4, 150).A != 0) return base64;
            using (Bitmap c = b.Clone(new Rectangle(34, 1, 233, 233), PixelFormat.Format32bppArgb))
            using (MemoryStream m = new MemoryStream()) { c.Save(m, ImageFormat.Png); return Convert.ToBase64String(m.ToArray()); }
        }
    }

    static string Icon(string path)
    {
        Guid iid = typeof(IShellItemImageFactory).GUID;
        object o;
        Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(Environment.ExpandEnvironmentVariables(path), IntPtr.Zero, ref iid, out o));
        SIZE s; s.cx = 128; s.cy = 128;
        IntPtr h;
        Marshal.ThrowExceptionForHR(((IShellItemImageFactory)o).GetImage(s, 4, out h)); // 4 = icone seule
        try
        {
            using (Bitmap b = new Bitmap(128, 128, PixelFormat.Format32bppPArgb))
            {
                BitmapData d = b.LockBits(new Rectangle(0, 0, 128, 128), ImageLockMode.WriteOnly, PixelFormat.Format32bppPArgb);
                BITMAPINFOHEADER bi = new BITMAPINFOHEADER();
                bi.size = 40; bi.w = 128; bi.h = -128; bi.planes = 1; bi.bits = 32;
                IntPtr dc = GetDC(IntPtr.Zero);
                int got = GetDIBits(dc, h, 0, 128, d.Scan0, ref bi, 0);
                ReleaseDC(IntPtr.Zero, dc);
                b.UnlockBits(d);
                if (got == 0) throw new Exception("Icône illisible");
                using (MemoryStream m = new MemoryStream()) { b.Save(m, ImageFormat.Png); return Convert.ToBase64String(m.ToArray()); }
            }
        }
        finally { DeleteObject(h); }
    }
}
